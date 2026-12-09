import express from 'express';
import { getDb } from '../db/database.js';
import { authenticateToken, authorizeRoles, ROLES } from '../middleware/auth.js';
import { parsePositiveInt, handleSqliteError } from '../utils/badge.helpers.js';

const router = express.Router();

// GET /api/companies
router.get(
  '/',
  authenticateToken,
  authorizeRoles(ROLES.SUPERADMIN, ROLES.NOC_ADMIN),
  (_req, res, next) => {
    try {
      const db = getDb();
      const companies = db
        .prepare(`
          SELECT c.*,
                 (SELECT COUNT(*) FROM users u WHERE u.company_id = c.id AND u.role = 'CLIENT') AS client_count,
                 (SELECT COUNT(*) FROM users u WHERE u.company_id = c.id AND u.role = 'BADGEOWNER') AS badgeowner_count,
                 (SELECT COUNT(*) FROM server_rooms sr WHERE sr.company_id = c.id) AS server_room_count
          FROM companies c
          ORDER BY c.name
        `)
        .all();

      return res.json({ companies });
    } catch (err) {
      return next(err);
    }
  }
);

// GET /api/companies/:id
router.get(
  '/:id',
  authenticateToken,
  authorizeRoles(ROLES.SUPERADMIN, ROLES.NOC_ADMIN, ROLES.CLIENT),
  (req, res, next) => {
    try {
      const id = parsePositiveInt(req.params.id);
      if (!id) {
        return res.status(400).json({ error: 'Ongeldig company-ID.' });
      }

      if (req.user.role === ROLES.CLIENT && req.user.company_id !== id) {
        return res.status(403).json({
          error: 'Geen toegang tot gegevens van een ander bedrijf.',
        });
      }

      const db = getDb();
      const company = db.prepare('SELECT * FROM companies WHERE id = ?').get(id);
      if (!company) {
        return res.status(404).json({ error: 'Company niet gevonden.' });
      }

      const serverRooms = db
        .prepare(`
          SELECT sr.id, sr.code, sr.name, sr.description,
                 h.id AS hall_id, h.code AS hall_code, h.name AS hall_name,
                 d.id AS datacenter_id, d.code AS datacenter_code, d.name AS datacenter_name, d.city AS datacenter_city
          FROM server_rooms sr
          INNER JOIN halls h ON h.id = sr.hall_id
          INNER JOIN datacenters d ON d.id = h.datacenter_id
          WHERE sr.company_id = ?
          ORDER BY d.code, h.code, sr.code
        `)
        .all(id);

      return res.json({ company: { ...company, server_rooms: serverRooms } });
    } catch (err) {
      return next(err);
    }
  }
);

// POST /api/companies
router.post(
  '/',
  authenticateToken,
  authorizeRoles(ROLES.SUPERADMIN),
  (req, res, next) => {
    try {
      const { name, contact_email, phone, address } = req.body ?? {};
      if (!name?.trim() || !contact_email?.trim()) {
        return res.status(400).json({
          error: 'Velden name en contact_email zijn verplicht.',
        });
      }

      const db = getDb();
      const result = db
        .prepare(`
          INSERT INTO companies (name, contact_email, phone, address)
          VALUES (?, ?, ?, ?)
        `)
        .run(
          name.trim(),
          contact_email.trim().toLowerCase(),
          phone ? String(phone).trim() : null,
          address ? String(address).trim() : null
        );

      const created = db
        .prepare('SELECT * FROM companies WHERE id = ?')
        .get(Number(result.lastInsertRowid));

      return res.status(201).json({ company: created });
    } catch (err) {
      return handleSqliteError(err, res, next);
    }
  }
);

// PUT /api/companies/:id
router.put(
  '/:id',
  authenticateToken,
  authorizeRoles(ROLES.SUPERADMIN),
  (req, res, next) => {
    try {
      const id = parsePositiveInt(req.params.id);
      if (!id) {
        return res.status(400).json({ error: 'Ongeldig company-ID.' });
      }

      const db = getDb();
      const existing = db.prepare('SELECT * FROM companies WHERE id = ?').get(id);
      if (!existing) {
        return res.status(404).json({ error: 'Company niet gevonden.' });
      }

      const name = req.body?.name !== undefined ? String(req.body.name).trim() : existing.name;
      const contactEmail =
        req.body?.contact_email !== undefined
          ? String(req.body.contact_email).trim().toLowerCase()
          : existing.contact_email;
      const phone =
        req.body?.phone !== undefined
          ? req.body.phone
            ? String(req.body.phone).trim()
            : null
          : existing.phone;
      const address =
        req.body?.address !== undefined
          ? req.body.address
            ? String(req.body.address).trim()
            : null
          : existing.address;

      if (!name || !contactEmail) {
        return res.status(400).json({
          error: 'Velden name en contact_email mogen niet leeg zijn.',
        });
      }

      db.prepare(`
        UPDATE companies
        SET name = ?, contact_email = ?, phone = ?, address = ?, updated_at = datetime('now')
        WHERE id = ?
      `).run(name, contactEmail, phone, address, id);

      const updated = db.prepare('SELECT * FROM companies WHERE id = ?').get(id);
      return res.json({ company: updated });
    } catch (err) {
      return handleSqliteError(err, res, next);
    }
  }
);

// DELETE /api/companies/:id
router.delete(
  '/:id',
  authenticateToken,
  authorizeRoles(ROLES.SUPERADMIN),
  (req, res, next) => {
    try {
      const id = parsePositiveInt(req.params.id);
      if (!id) {
        return res.status(400).json({ error: 'Ongeldig company-ID.' });
      }

      const db = getDb();
      const result = db.prepare('DELETE FROM companies WHERE id = ?').run(id);
      if (result.changes === 0) {
        return res.status(404).json({ error: 'Company niet gevonden.' });
      }

      return res.json({ message: 'Company verwijderd.' });
    } catch (err) {
      return handleSqliteError(err, res, next);
    }
  }
);

export default router;
