import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { getDb } from '../db/database.js';

function timingSafeSecretEqual(provided, expected) {
  if (typeof provided !== 'string' || typeof expected !== 'string') {
    return false;
  }
  // Hash beide sleutels eerst naar gelijke lengte (32 bytes) zodat lengteverschillen geen timing-info lekken
  const providedDigest = crypto.createHash('sha256').update(provided, 'utf8').digest();
  const expectedDigest = crypto.createHash('sha256').update(expected, 'utf8').digest();
  return crypto.timingSafeEqual(providedDigest, expectedDigest);
}

export const ROLES = Object.freeze({
  SUPERADMIN: 'SUPERADMIN',
  NOC_ADMIN: 'NOC_ADMIN',
  SECURITY: 'SECURITY',
  CLIENT: 'CLIENT',
  BADGEOWNER: 'BADGEOWNER',
});

export function authenticateToken(req, res, next) {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({
      error: 'Authenticatie vereist. Stuur een geldig Bearer token mee.',
    });
  }

  const token = authHeader.slice(7).trim();

  if (!token) {
    return res.status(401).json({
      error: 'Authenticatie vereist. Token ontbreekt.',
    });
  }

  try {
    const payload = jwt.verify(token, env.jwtSecret);
    const userId = Number(payload.sub);

    if (!Number.isInteger(userId)) {
      return res.status(401).json({ error: 'Ongeldig token.' });
    }

    const db = getDb();
    const user = db
      .prepare(`
        SELECT u.id, u.email, u.role, u.first_name, u.last_name, u.phone,
               u.company_id, u.is_active, c.name AS company_name
        FROM users u
        LEFT JOIN companies c ON c.id = u.company_id
        WHERE u.id = ?
      `)
      .get(userId);

    if (!user) {
      return res.status(401).json({ error: 'Gebruiker bestaat niet meer.' });
    }

    if (user.is_active !== 1) {
      return res.status(403).json({ error: 'Account is gedeactiveerd.' });
    }

    req.user = {
      id: user.id,
      email: user.email,
      role: user.role,
      first_name: user.first_name,
      last_name: user.last_name,
      phone: user.phone,
      company_id: user.company_id,
      company_name: user.company_name,
    };

    return next();
  } catch (err) {
    if (err.name === 'TokenExpiredError') {
      return res.status(401).json({ error: 'Sessie is verlopen. Log opnieuw in.' });
    }
    return res.status(401).json({ error: 'Ongeldig of verlopen token.' });
  }
}

export function authorizeRoles(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Authenticatie vereist.' });
    }

    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        error: 'Onvoldoende rechten om deze actie uit te voeren.',
      });
    }

    return next();
  };
}

/**
 * Staat toegang toe voor fysieke entry point scanners via de header `x-scanner-api-key`
 * OF voor ingelogde gebruikers met een toegestane rol (bijv. voor de scanner-simulator).
 */
export function authenticateScannerOrRoles(...allowedRoles) {
  return (req, res, next) => {
    const apiKey = req.headers['x-scanner-api-key'];
    if (typeof apiKey === 'string' && apiKey.trim() !== '') {
      if (timingSafeSecretEqual(apiKey.trim(), env.scannerApiKey)) {
        req.scannerAuth = { type: 'API_KEY' };
        return next();
      }
      return res.status(401).json({ error: 'Ongeldige scanner API-sleutel.' });
    }

    return authenticateToken(req, res, () => {
      if (!allowedRoles.includes(req.user.role)) {
        return res.status(403).json({
          error: 'Onvoldoende rechten om de scanner-verificatie te gebruiken.',
        });
      }
      req.scannerAuth = { type: 'USER', userId: req.user.id, role: req.user.role };
      return next();
    });
  };
}
