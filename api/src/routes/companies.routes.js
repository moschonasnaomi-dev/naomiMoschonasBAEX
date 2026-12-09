/**
 * Klantbedrijven-routes (`/api/companies`).
 *
 * Autorisatieregels:
 * - `GET /`: SUPERADMIN en NOC_ADMIN (volledige bedrijvenlijst inclusief tellers)
 * - `GET /:id`: SUPERADMIN, NOC_ADMIN en CLIENT (CLIENT uitsluitend het eigen bedrijf -> anders 403)
 * - `POST /`, `PUT /:id`, `DELETE /:id`: uitsluitend SUPERADMIN
 */
import express from 'express';
import { getDb } from '../db/database.js';
import { authenticateToken, authorizeRoles, ROLES } from '../middleware/auth.js';
import {
  parsePositiveInt,
  isValidEmail,
  parseRequiredString,
  parseOptionalString,
  handleSqliteError,
} from '../utils/badge.helpers.js';
import {
  recordAuditLog,
  AUDIT_ACTIONS,
  AUDIT_ENTITIES,
} from '../utils/audit.helpers.js';

const router = express.Router();

// GET /api/companies — lijst van alle bedrijven inclusief aantallen clients, badgeowners en cages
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

// GET /api/companies/:id — detail van één bedrijf inclusief toegewezen serverruimtes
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

      // Tenant-isolatie: een CLIENT mag nooit een ander bedrijf opvragen door het ID in de URL te wijzigen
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
      const name = parseRequiredString(req.body?.name);
      const contactEmail = parseRequiredString(req.body?.contact_email)?.toLowerCase() ?? null;
      const parsedPhone = parseOptionalString(req.body?.phone);
      const parsedAddress = parseOptionalString(req.body?.address);
      if (!name || !contactEmail) {
        return res.status(400).json({
          error: 'Velden Bedrijfsnaam en Contact e-mailadres zijn verplicht.',
        });
      }
      if (!isValidEmail(contactEmail)) {
        return res.status(400).json({
          error: 'Ongeldig formaat voor Contact e-mailadres.',
        });
      }
      if (!parsedPhone.valid || !parsedAddress.valid) {
        return res.status(400).json({
          error: 'Velden Telefoonnummer en Adres moeten geldige tekst zijn.',
        });
      }

      const db = getDb();
      const result = db
        .prepare(`
          INSERT INTO companies (name, contact_email, phone, address)
          VALUES (?, ?, ?, ?)
        `)
        .run(name, contactEmail, parsedPhone.value, parsedAddress.value);

      const created = db
        .prepare('SELECT * FROM companies WHERE id = ?')
        .get(Number(result.lastInsertRowid));

      recordAuditLog(db, {
        actor: req.user,
        action: AUDIT_ACTIONS.CREATE,
        entityType: AUDIT_ENTITIES.COMPANY,
        entityId: created.id,
        entityLabel: created.name,
        summary: `Bedrijf ${created.name} aangemaakt (${created.contact_email}).`,
      });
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

      const name =
        req.body?.name !== undefined ? parseRequiredString(req.body.name) : existing.name;
      const contactEmail =
        req.body?.contact_email !== undefined
          ? (parseRequiredString(req.body.contact_email)?.toLowerCase() ?? null)
          : existing.contact_email;
      let phone = existing.phone;
      if (req.body?.phone !== undefined) {
        const parsedPhone = parseOptionalString(req.body.phone);
        if (!parsedPhone.valid) {
          return res.status(400).json({ error: 'Veld Telefoonnummer moet een geldige tekst zijn.' });
        }
        phone = parsedPhone.value;
      }
      let address = existing.address;
      if (req.body?.address !== undefined) {
        const parsedAddress = parseOptionalString(req.body.address);
        if (!parsedAddress.valid) {
          return res.status(400).json({ error: 'Veld Adres moet een geldige tekst zijn.' });
        }
        address = parsedAddress.value;
      }

      if (!name || !contactEmail) {
        return res.status(400).json({
          error: 'Velden Bedrijfsnaam en Contact e-mailadres mogen niet leeg zijn.',
        });
      }
      if (!isValidEmail(contactEmail)) {
        return res.status(400).json({
          error: 'Ongeldig formaat voor Contact e-mailadres.',
        });
      }

      db.prepare(`
        UPDATE companies
        SET name = ?, contact_email = ?, phone = ?, address = ?, updated_at = datetime('now')
        WHERE id = ?
      `).run(name, contactEmail, phone, address, id);

      const updated = db.prepare('SELECT * FROM companies WHERE id = ?').get(id);
      recordAuditLog(db, {
        actor: req.user,
        action: AUDIT_ACTIONS.UPDATE,
        entityType: AUDIT_ENTITIES.COMPANY,
        entityId: updated.id,
        entityLabel: updated.name,
        summary: `Bedrijf ${updated.name} bijgewerkt.`,
      });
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
      const existing = db.prepare('SELECT id, name FROM companies WHERE id = ?').get(id);
      if (!existing) {
        return res.status(404).json({ error: 'Company niet gevonden.' });
      }
      db.prepare('DELETE FROM companies WHERE id = ?').run(id);
      recordAuditLog(db, {
        actor: req.user,
        action: AUDIT_ACTIONS.DELETE,
        entityType: AUDIT_ENTITIES.COMPANY,
        entityId: existing.id,
        entityLabel: existing.name,
        summary: `Bedrijf ${existing.name} verwijderd.`,
      });

      return res.json({ message: 'Company verwijderd.' });
    } catch (err) {
      return handleSqliteError(err, res, next);
    }
  }
);

export default router;
