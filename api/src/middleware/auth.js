/**
 * Authenticatie- en autorisatie-middleware (JWT + RBAC + fysieke scanner API-key).
 *
 * Belangrijkste beveiligingsprincipes:
 * - Authenticatie (401): verifieert wie de gebruiker is via een signed JWT Bearer-token
 *   én controleert bij elk request in de database of de gebruiker nog bestaat en actief is
 *   (zodat gedeactiveerde accounts direct worden geblokkeerd zonder te wachten op token-verloop).
 * - Autorisatie / RBAC (403): controleert via `authorizeRoles(...)` of de rol van de
 *   ingelogde gebruiker toegang heeft tot de opgevraagde route.
 * - Constant-time vergelijking (`crypto.timingSafeEqual`) voor de fysieke scanner API-sleutel
 *   om timing-attacks te voorkomen.
 */
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { getDb } from '../db/database.js';

/**
 * Vergelijkt twee geheime strings in constante tijd (bescherming tegen timing-attacks).
 */
function timingSafeSecretEqual(provided, expected) {
  if (typeof provided !== 'string' || typeof expected !== 'string') {
    return false;
  }
  // Hash beide sleutels eerst naar gelijke lengte (32 bytes) zodat lengteverschillen geen timing-info lekken
  const providedDigest = crypto.createHash('sha256').update(provided, 'utf8').digest();
  const expectedDigest = crypto.createHash('sha256').update(expected, 'utf8').digest();
  return crypto.timingSafeEqual(providedDigest, expectedDigest);
}

/**
 * Centrale lijst van alle 5 RBAC-rollen in het systeem (bevroren tegen onbedoelde wijzigingen).
 */
export const ROLES = Object.freeze({
  SUPERADMIN: 'SUPERADMIN',
  NOC_ADMIN: 'NOC_ADMIN',
  SECURITY: 'SECURITY',
  CLIENT: 'CLIENT',
  BADGEOWNER: 'BADGEOWNER',
});

/**
 * Express-middleware die het JWT uit de `Authorization: Bearer <token>` header verifieert
 * en de actuele gebruikersgegevens uit de database op `req.user` plaatst.
 * - Geeft 401 Unauthorized bij ontbrekend, ongeldig of verlopen token.
 * - Geeft 403 Forbidden als het account inmiddels is gedeactiveerd.
 */
export function authenticateToken(req, res, next) {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({
      error: 'Authenticatie vereist. Stuur een geldig Bearer token mee.',
    });
  }

  // Hergebruik het al geverifieerde gebruikersobject als de pre-route SECURITY-guard
  // dit exacte Authorization-header al in dit request heeft gevalideerd (voorkomt dubbele DB-query)
  if (req.user && req._verifiedAuthHeader === authHeader) {
    return next();
  }

  // Strip het voorvoegsel "Bearer " (7 tekens) om het kale JWT over te houden
  const token = authHeader.slice(7).trim();

  if (!token) {
    return res.status(401).json({
      error: 'Authenticatie vereist. Token ontbreekt.',
    });
  }

  try {
    // Controleert handtekening met env.jwtSecret, algoritme (HS256) én vervaldatum (`exp`)
    const payload = jwt.verify(token, env.jwtSecret, { algorithms: ['HS256'] });
    const userId = Number(payload.sub);

    if (!Number.isInteger(userId)) {
      return res.status(401).json({ error: 'Ongeldig token.' });
    }

    // Haal altijd de meest recente rol, company_id en is_active-status uit de database
    // zodat een rolwijziging of deactivatie onmiddellijk effect heeft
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
    req._verifiedAuthHeader = authHeader;

    return next();
  } catch (err) {
    if (err.name === 'TokenExpiredError') {
      return res.status(401).json({ error: 'Sessie is verlopen. Log opnieuw in.' });
    }
    return res.status(401).json({ error: 'Ongeldig of verlopen token.' });
  }
}

/**
 * Middleware-factory voor rolgebaseerde toegangscontrole (RBAC).
 * Voorbeeld: `authorizeRoles(ROLES.SUPERADMIN, ROLES.NOC_ADMIN)`
 * Moet altijd ná `authenticateToken` staan zodat `req.user` gevuld is.
 */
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
 * Hybride authenticatie voor het entry point scanner-endpoint (`POST /api/scanners/verify`):
 * 1. Fysieke deurscanners sturen de header `x-scanner-api-key` mee (zonder gebruikersaccount).
 * 2. Als die header ontbreekt, valt het endpoint terug op normale JWT-authenticatie + RBAC
 *    zodat een ingelogde SUPERADMIN de scanner-simulator in de frontend kan gebruiken.
 */
export function authenticateScannerOrRoles(...allowedRoles) {
  return (req, res, next) => {
    const apiKey = req.headers['x-scanner-api-key'];
    if (typeof apiKey === 'string' && apiKey.trim() !== '') {
      if (timingSafeSecretEqual(apiKey.trim(), env.scannerApiKey)) {
        req.scannerKeyRateLimit?.reset();
        req.scannerAuth = { type: 'API_KEY' };
        return next();
      }
      req.scannerKeyRateLimit?.recordFailure();
      return res.status(401).json({ error: 'Ongeldige scanner API-sleutel.' });
    }

    // Geen scanner-API-key meegegeven -> controleer gebruikers-JWT en toegestane rollen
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
