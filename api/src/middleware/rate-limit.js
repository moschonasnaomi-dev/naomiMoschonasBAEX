/**
 * In-memory brute-force rate limiter voor `POST /api/auth/login`.
 *
 * Werking:
 * - Telt uitsluitend MISLUKTE inlogpogingen per combinatie van IP-adres + e-mailadres.
 * - Bij overschrijding van `maxAttempts` (standaard 10 binnen 15 min) antwoordt de API
 *   met HTTP `429 Too Many Requests` en een standaard `Retry-After` header.
 * - Bij een geslaagde login wordt de teller direct gereset (`reset()`).
 *
 * Opmerking voor schaalbaarheid: in een multi-instance productieomgeving kan de
 * interne `Map` zonder wijziging aan de routes worden vervangen door Redis.
 */
const DEFAULT_WINDOW_MS = 15 * 60 * 1000; // 15 minuten
const DEFAULT_MAX_ATTEMPTS = 10;

/**
 * Bepaalt het IP-adres van de client (houdt rekening met reverse proxy header `x-forwarded-for`).
 */
function getClientIp(req) {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

/**
 * Bouwt een unieke sleutel per IP + e-mailadres.
 * Zo blokkeert een aanvaller op één e-mailadres niet per ongeluk legitieme collega's
 * op hetzelfde bedrijfsnetwerk (NAT-IP) met een ander e-mailadres.
 */
function getRateLimitKey(req) {
  const ip = getClientIp(req);
  const rawEmail = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  return `${ip}::${rawEmail || '*'}`;
}

/**
 * Factory-functie die een geconfigureerde rate-limit middleware teruggeeft.
 * Export als factory maakt het eenvoudig om in tests met kleine limieten/vensters te testen.
 */
export function createLoginRateLimiter({
  windowMs = Number(process.env.LOGIN_RATE_LIMIT_WINDOW_MS) || DEFAULT_WINDOW_MS,
  maxAttempts = Number(process.env.LOGIN_RATE_LIMIT_MAX) || DEFAULT_MAX_ATTEMPTS,
} = {}) {
  // Bewaart per sleutel `{ count, resetAt }` in het geheugen
  const attempts = new Map();

  // Eenvoudige geheugenopruiming: voorkomt dat de Map onbeperkt groeit bij veel unieke pogingen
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

    // Blokkeer direct als de limiet binnen het huidige tijdvenster al bereikt is
    if (entry && entry.resetAt > now && entry.count >= maxAttempts) {
      const retryAfterSec = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
      const retryMinutes = Math.max(1, Math.ceil(retryAfterSec / 60));
      res.setHeader('Retry-After', String(retryAfterSec));
      return res.status(429).json({
        error: `Te veel mislukte inlogpogingen. Probeer het over ${retryMinutes} ${retryMinutes === 1 ? 'minuut' : 'minuten'} opnieuw.`,
      });
    }

    // Hang helper-methodes op `req` zodat de login-route alleen echte fouten meetelt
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

  // Handige reset-methode voor geautomatiseerde tests
  middleware.clearAll = () => attempts.clear();
  return middleware;
}

export const loginRateLimiter = createLoginRateLimiter();
