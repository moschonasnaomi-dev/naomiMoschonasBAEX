import express from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { getDb } from '../db/database.js';
import { env } from '../config/env.js';
import { authenticateToken } from '../middleware/auth.js';
import { loginRateLimiter } from '../middleware/rate-limit.js';

const router = express.Router();

// POST /api/auth/login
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

    const user = db
      .prepare(`
        SELECT u.id, u.email, u.password_hash, u.role, u.first_name, u.last_name,
               u.phone, u.company_id, u.is_active, c.name AS company_name
        FROM users u
        LEFT JOIN companies c ON c.id = u.company_id
        WHERE LOWER(u.email) = ?
      `)
      .get(normalizedEmail);

    if (!user) {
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

    req.loginRateLimit?.reset();

    const token = jwt.sign(
      {
        sub: user.id,
        role: user.role,
        company_id: user.company_id,
      },
      env.jwtSecret,
      { expiresIn: env.jwtExpiresIn }
    );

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

// GET /api/auth/me
router.get('/me', authenticateToken, (req, res) => {
  return res.json({ user: req.user });
});

export default router;
