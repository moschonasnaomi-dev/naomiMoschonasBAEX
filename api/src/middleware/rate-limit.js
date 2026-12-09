const DEFAULT_WINDOW_MS = 15 * 60 * 1000; // 15 minuten
const DEFAULT_MAX_ATTEMPTS = 10;

function getClientIp(req) {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

function getRateLimitKey(req) {
  const ip = getClientIp(req);
  const rawEmail = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  return `${ip}::${rawEmail || '*'}`;
}

export function createLoginRateLimiter({
  windowMs = Number(process.env.LOGIN_RATE_LIMIT_WINDOW_MS) || DEFAULT_WINDOW_MS,
  maxAttempts = Number(process.env.LOGIN_RATE_LIMIT_MAX) || DEFAULT_MAX_ATTEMPTS,
} = {}) {
  const attempts = new Map();

  function pruneExpired(now) {
    if (attempts.size < 200) return;
    for (const [key, entry] of attempts.entries()) {
      if (entry.resetAt <= now) {
        attempts.delete(key);
      }
    }
  }

  function middleware(req, res, next) {
    const now = Date.now();
    pruneExpired(now);

    const key = getRateLimitKey(req);
    const entry = attempts.get(key);

    if (entry && entry.resetAt > now && entry.count >= maxAttempts) {
      const retryAfterSec = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
      const retryMinutes = Math.max(1, Math.ceil(retryAfterSec / 60));
      res.setHeader('Retry-After', String(retryAfterSec));
      return res.status(429).json({
        error: `Te veel mislukte inlogpogingen. Probeer het over ${retryMinutes} ${retryMinutes === 1 ? 'minuut' : 'minuten'} opnieuw.`,
      });
    }

    req.loginRateLimit = {
      recordFailure: () => {
        const ts = Date.now();
        const current = attempts.get(key);
        if (!current || current.resetAt <= ts) {
          attempts.set(key, { count: 1, resetAt: ts + windowMs });
        } else {
          current.count += 1;
        }
      },
      reset: () => {
        attempts.delete(key);
      },
    };

    return next();
  }

  middleware.clearAll = () => attempts.clear();
  return middleware;
}

export const loginRateLimiter = createLoginRateLimiter();
