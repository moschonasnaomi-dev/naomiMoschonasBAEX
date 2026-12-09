/**
 * In-memory brute-force rate limiters voor `POST /api/auth/login` en `POST /api/scanners/verify`.
 *
 * Werking:
 * - Telt uitsluitend MISLUKTE pogingen per combinatie van IP-adres + e-mailadres (standaard 10/15 min)
 *   én een overkoepelende per-IP limiet tegen password spraying over meerdere accounts (standaard 50/15 min).
 * - Gebruikt `req.ip` (zonder ongeconfigureerde `X-Forwarded-For`-headers blind te vertrouwen),
 *   zodat een aanvaller de limiet niet kan omzeilen door een nep-header mee te sturen.
 * - Begrenst het geheugengebruik van de in-memory `Map` met een harde bovengrens (`MAX_TRACKED_KEYS`).
 * - Bij overschrijding antwoordt de API met HTTP `429 Too Many Requests` en een `Retry-After` header.
 *
 * Opmerking voor schaalbaarheid: in een multi-instance productieomgeving kan de
 * interne `Map` zonder wijziging aan de routes worden vervangen door Redis.
 */
import { env } from '../config/env.js';

const MAX_TRACKED_KEYS = 5000;

/**
 * Bepaalt het IP-adres van de client op een niet-spoofbare manier.
 * Gebruikt `req.ip` van Express (respecteert `X-Forwarded-For` uitsluitend als
 * `app.set('trust proxy', ...)` expliciet is ingeschakeld voor een reverse proxy).
 */
function getClientIp(req) {
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

/**
 * Bouwt een unieke sleutel per IP + e-mailadres.
 * Zo blokkeert een aanvaller op één e-mailadres niet per ongeluk legitieme collega's
 * op hetzelfde bedrijfsnetwerk (NAT-IP) met een ander e-mailadres.
 */
function getLoginAccountKey(req) {
  const ip = getClientIp(req);
  const rawEmail = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  return `${ip}::${rawEmail || '*'}`;
}

/**
 * Ruimt verlopen sleutels op en begrenst de Map-grootte om geheugenuitputting (DoS) te voorkomen.
 */
function pruneAndBoundMap(map, now) {
  if (map.size >= 200) {
    for (const [key, entry] of map.entries()) {
      if (entry.resetAt <= now) {
        map.delete(key);
      }
    }
  }
  while (map.size >= MAX_TRACKED_KEYS) {
    const oldestKey = map.keys().next().value;
    if (oldestKey === undefined) break;
    map.delete(oldestKey);
  }
}

function incrementCounter(map, key, windowMs, now) {
  const current = map.get(key);
  if (!current || current.resetAt <= now) {
    pruneAndBoundMap(map, now);
    map.set(key, { count: 1, resetAt: now + windowMs });
  } else {
    current.count += 1;
  }
}

/**
 * Factory-functie voor login brute-force & password-spraying bescherming.
 * Export als factory maakt het eenvoudig om in tests met kleine limieten/vensters te testen.
 */
export function createLoginRateLimiter({
  windowMs = env.loginRateLimitWindowMs,
  maxAttempts = env.loginRateLimitMax,
  maxIpAttempts = env.loginRateLimitMax * 5,
} = {}) {
  // Bewaart per sleutel `{ count, resetAt }` in het geheugen
  const accountAttempts = new Map();
  const ipAttempts = new Map();

  function middleware(req, res, next) {
    const now = Date.now();
    pruneAndBoundMap(accountAttempts, now);
    pruneAndBoundMap(ipAttempts, now);

    const ipKey = getClientIp(req);
    const accountKey = getLoginAccountKey(req);
    const accountEntry = accountAttempts.get(accountKey);
    const ipEntry = ipAttempts.get(ipKey);

    const accountBlocked =
      accountEntry && accountEntry.resetAt > now && accountEntry.count >= maxAttempts;
    const ipBlocked = ipEntry && ipEntry.resetAt > now && ipEntry.count >= maxIpAttempts;

    if (accountBlocked || ipBlocked) {
      const resetAt = Math.max(
        accountBlocked ? accountEntry.resetAt : 0,
        ipBlocked ? ipEntry.resetAt : 0
      );
      const retryAfterSec = Math.max(1, Math.ceil((resetAt - now) / 1000));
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
        incrementCounter(accountAttempts, accountKey, windowMs, ts);
        incrementCounter(ipAttempts, ipKey, windowMs, ts);
      },
      reset: () => {
        accountAttempts.delete(accountKey);
      },
    };

    return next();
  }

  // Handige reset-methode voor geautomatiseerde tests
  middleware.clearAll = () => {
    accountAttempts.clear();
    ipAttempts.clear();
  };
  return middleware;
}

/**
 * Factory-functie die ongeldige `x-scanner-api-key` pogingen op `POST /api/scanners/verify`
 * per IP rate-limit tegen brute-force op de apparaat-API-sleutel.
 */
export function createScannerKeyRateLimiter({
  windowMs = env.loginRateLimitWindowMs,
  maxAttempts = 20,
} = {}) {
  const attempts = new Map();

  function middleware(req, res, next) {
    const apiKey = req.headers['x-scanner-api-key'];
    if (typeof apiKey !== 'string' || apiKey.trim() === '') {
      return next();
    }

    const now = Date.now();
    pruneAndBoundMap(attempts, now);

    const ipKey = getClientIp(req);
    const entry = attempts.get(ipKey);

    if (entry && entry.resetAt > now && entry.count >= maxAttempts) {
      const retryAfterSec = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      return res.status(429).json({
        error: 'Te veel ongeldige scanner API-sleutelpogingen. Probeer het later opnieuw.',
      });
    }

    req.scannerKeyRateLimit = {
      recordFailure: () => {
        incrementCounter(attempts, ipKey, windowMs, Date.now());
      },
      reset: () => {
        attempts.delete(ipKey);
      },
    };

    return next();
  }

  middleware.clearAll = () => attempts.clear();
  return middleware;
}

export const loginRateLimiter = createLoginRateLimiter();
export const scannerKeyRateLimiter = createScannerKeyRateLimiter();
