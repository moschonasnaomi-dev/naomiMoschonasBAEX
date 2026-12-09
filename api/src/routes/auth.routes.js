/**
 * Authenticatie-routes (`/api/auth`).
 *
 * - `POST /api/auth/login`: verifieert e-mail + bcrypt-wachtwoord met brute-force rate limiting
 *   en geeft een ondertekend JWT-token + gebruikersprofiel terug.
 * - `GET /api/auth/me`: controleert het huidige JWT-token en geeft de actuele sessiegegevens terug.
 */
import express from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { getDb } from '../db/database.js';
import { env } from '../config/env.js';
import { authenticateToken } from '../middleware/auth.js';
import { loginRateLimiter } from '../middleware/rate-limit.js';

const router = express.Router();

// Dummy bcrypt-hash zodat ook een onbekend e-mailadres dezelfde rekentijd (~60ms) kost
// en aanvallers via responstijden niet kunnen achterhalen of een account bestaat
const DUMMY_PASSWORD_HASH = bcrypt.hashSync('dummy-timing-guard-datacenter-2026', 10);

/**
 * POST /api/auth/login
 * Publiek endpoint, beschermd door `loginRateLimiter` (HTTP 429 bij te veel mislukte pogingen).
 */
router.post('/login', loginRateLimiter, async (req, res, next) => {
  try {
    const { email, password } = req.body ?? {};

    if (typeof email !== 'string' || typeof password !== 'string' || !email.trim() || !password) {
      return res.status(400).json({
        error: 'E-mailadres en wachtwoord zijn verplicht.',
      });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const db = getDb();

    // Zoek gebruiker hoofdletterongevoelig op e-mailadres
    const user = db
      .prepare(`
        SELECT u.id, u.email, u.password_hash, u.role, u.first_name, u.last_name,
               u.phone, u.company_id, u.is_active, c.name AS company_name
        FROM users u
        LEFT JOIN companies c ON c.id = u.company_id
        WHERE LOWER(u.email) = ?
      `)
      .get(normalizedEmail);

    // Zelfde vage foutmelding én vergelijkbare bcrypt-rekentijd voorkomt user-enumeration (ook via timing)
    if (!user) {
      await bcrypt.compare(password, DUMMY_PASSWORD_HASH);
      req.loginRateLimit?.recordFailure();
      return res.status(401).json({ error: 'Ongeldige inloggegevens.' });
    }

    const passwordValid = await bcrypt.compare(password, user.password_hash);
    if (!passwordValid) {
      req.loginRateLimit?.recordFailure();
      return res.status(401).json({ error: 'Ongeldige inloggegevens.' });
    }

    if (user.is_active !== 1) {
      req.loginRateLimit?.recordFailure();
      return res.status(403).json({ error: 'Dit account is gedeactiveerd.' });
    }

    // Geslaagde login -> wis eerdere mislukte pogingen uit de rate limiter
    req.loginRateLimit?.reset();

    // Stel een stateless JWT op met minimale claims (subject = gebruikers-ID, rol en bedrijf)
    const token = jwt.sign(
      {
        sub: user.id,
        role: user.role,
        company_id: user.company_id,
      },
      env.jwtSecret,
      { algorithm: 'HS256', expiresIn: env.jwtExpiresIn }
    );

    // Stuur nooit `password_hash` terug in de JSON-response
    return res.json({
      token,
      user: {
        id: user.id,
        email: user.email,
        role: user.role,
        first_name: user.first_name,
        last_name: user.last_name,
        phone: user.phone,
        company_id: user.company_id,
        company_name: user.company_name,
      },
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * GET /api/auth/me
 * Wordt door de frontend gebruikt bij het herladen van de pagina om het opgeslagen JWT te valideren.
 */
router.get('/me', authenticateToken, (req, res) => {
  return res.json({ user: req.user });
});

export default router;
