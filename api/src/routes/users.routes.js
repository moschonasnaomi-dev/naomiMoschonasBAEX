/**
 * Gebruikersbeheer-routes (`/api/users`).
 *
 * Autorisatieregels:
 * - `SUPERADMIN`: volledig beheer over alle gebruikersrollen (behalve eigen rol/deactivatie/verwijdering).
 * - `NOC_ADMIN`: mag alleen `CLIENT`- en `BADGEOWNER`-accounts bekijken/verwijderen, en
 *   uitsluitend `CLIENT`-accounts aanmaken of wijzigen (nooit `SUPERADMIN`, `NOC_ADMIN` of `SECURITY`).
 * - Badgeowners worden altijd via `/api/badgeowners` aangemaakt/gewijzigd zodat de bijbehorende
 *   badge en serverruimte-koppelingen in één transactie consistent blijven.
 */
import express from 'express';
import bcrypt from 'bcryptjs';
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

const ALL_ROLES = Object.values(ROLES);
// Rollen die een NOC_ADMIN mag raadplegen/beheren (nooit hogere of beveiligingsrollen)
const NOC_MANAGED_ROLES = [ROLES.CLIENT, ROLES.BADGEOWNER];

const USER_SELECT = `
  SELECT u.id, u.email, u.role, u.first_name, u.last_name, u.phone,
         u.company_id, u.is_active, u.created_at, u.updated_at,
         c.name AS company_name
  FROM users u
  LEFT JOIN companies c ON c.id = u.company_id
`;

/** Zet SQLite's `is_active` (0/1) om naar een echte boolean en sluit `password_hash` uit. */
function formatUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    email: row.email,
    role: row.role,
    first_name: row.first_name,
    last_name: row.last_name,
    phone: row.phone,
    company_id: row.company_id,
    company_name: row.company_name,
    is_active: row.is_active === 1,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

// GET /api/users — optioneel filteren op `role` en `company_id`
router.get(
  '/',
  authenticateToken,
  authorizeRoles(ROLES.SUPERADMIN, ROLES.NOC_ADMIN),
  (req, res, next) => {
    try {
      const db = getDb();
      const conditions = [];
      const params = [];

      // Beperk zichtbaarheid voor NOC_ADMIN hard op de backend (nooit alleen in de UI)
      if (req.user.role === ROLES.NOC_ADMIN) {
        if (req.query.role !== undefined) {
          const requestedRole = String(req.query.role).trim().toUpperCase();
          if (!NOC_MANAGED_ROLES.includes(requestedRole)) {
            return res.status(403).json({
              error: 'NOC Admins hebben uitsluitend toegang tot clients en badgeowners.',
            });
          }
          conditions.push('u.role = ?');
          params.push(requestedRole);
        } else {
          conditions.push("u.role IN ('CLIENT', 'BADGEOWNER')");
        }
      } else if (req.query.role !== undefined) {
        const requestedRole = String(req.query.role).trim().toUpperCase();
        if (!ALL_ROLES.includes(requestedRole)) {
          return res.status(400).json({ error: 'Ongeldige rolfilter.' });
        }
        conditions.push('u.role = ?');
        params.push(requestedRole);
      }

      if (req.query.company_id !== undefined) {
        const companyId = parsePositiveInt(req.query.company_id);
        if (!companyId) {
          return res.status(400).json({ error: 'Ongeldige Company-parameter.' });
        }
        conditions.push('u.company_id = ?');
        params.push(companyId);
      }

      const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
      const rows = db
        .prepare(`${USER_SELECT} ${whereClause} ORDER BY u.role, u.last_name, u.first_name`)
        .all(...params);

      return res.json({ users: rows.map(formatUser) });
    } catch (err) {
      return next(err);
    }
  }
);

// GET /api/users/:id
router.get(
  '/:id',
  authenticateToken,
  authorizeRoles(ROLES.SUPERADMIN, ROLES.NOC_ADMIN),
  (req, res, next) => {
    try {
      const id = parsePositiveInt(req.params.id);
      if (!id) {
        return res.status(400).json({ error: 'Ongeldig gebruikers-ID.' });
      }

      const db = getDb();
      const row = db.prepare(`${USER_SELECT} WHERE u.id = ?`).get(id);
      if (!row) {
        return res.status(404).json({ error: 'Gebruiker niet gevonden.' });
      }

      if (req.user.role === ROLES.NOC_ADMIN && !NOC_MANAGED_ROLES.includes(row.role)) {
        return res.status(403).json({
          error: 'NOC Admins mogen alleen clients en badgeowners raadplegen.',
        });
      }

      return res.json({ user: formatUser(row) });
    } catch (err) {
      return next(err);
    }
  }
);

// POST /api/users
router.post(
  '/',
  authenticateToken,
  authorizeRoles(ROLES.SUPERADMIN, ROLES.NOC_ADMIN),
  async (req, res, next) => {
    try {
      const { email, password, role, first_name, last_name, phone, company_id, is_active } =
        req.body ?? {};

      const normalizedRole = typeof role === 'string' ? role.trim().toUpperCase() : '';
      if (!ALL_ROLES.includes(normalizedRole)) {
        return res.status(400).json({
          error: `Ongeldige rol. Kies uit: ${ALL_ROLES.join(', ')}.`,
        });
      }

      if (normalizedRole === ROLES.BADGEOWNER) {
        return res.status(400).json({
          error: 'Gebruik POST /api/badgeowners om een badgeowner inclusief badge aan te maken.',
        });
      }

      if (req.user.role === ROLES.NOC_ADMIN && normalizedRole !== ROLES.CLIENT) {
        return res.status(403).json({
          error: 'NOC Admins mogen alleen CLIENT-accounts (of badgeowners via /api/badgeowners) aanmaken.',
        });
      }

      const resolvedEmail = parseRequiredString(email)?.toLowerCase() ?? null;
      const resolvedFirstName = parseRequiredString(first_name);
      const resolvedLastName = parseRequiredString(last_name);
      const parsedPhone = parseOptionalString(phone);

      if (!resolvedEmail || !password || !resolvedFirstName || !resolvedLastName) {
        return res.status(400).json({
          error: 'Velden Voornaam, Achternaam, E-mailadres en Wachtwoord zijn verplicht.',
        });
      }

      if (!isValidEmail(resolvedEmail)) {
        return res.status(400).json({
          error: 'Ongeldig e-mailadres.',
        });
      }

      if (!parsedPhone.valid) {
        return res.status(400).json({
          error: 'Veld Telefoonnummer moet een geldige tekst zijn.',
        });
      }

      if (typeof password !== 'string' || password.length < 6) {
        return res.status(400).json({
          error: 'Wachtwoord moet minimaal 6 tekens bevatten.',
        });
      }

      const db = getDb();
      let resolvedCompanyId = null;

      if (normalizedRole === ROLES.CLIENT) {
        resolvedCompanyId = parsePositiveInt(company_id);
        if (!resolvedCompanyId) {
          return res.status(400).json({
            error: 'Een CLIENT-account moet aan een geldige Company gekoppeld worden.',
          });
        }
        const company = db
          .prepare('SELECT id FROM companies WHERE id = ?')
          .get(resolvedCompanyId);
        if (!company) {
          return res.status(404).json({ error: 'Opgegeven company niet gevonden.' });
        }
      } else if (company_id !== undefined && company_id !== null && company_id !== '') {
        return res.status(400).json({
          error: `Rol ${normalizedRole} mag niet gekoppeld worden aan een Company.`,
        });
      }

      const passwordHash = await bcrypt.hash(password, 10);
      const activeFlag = is_active === false || is_active === 0 ? 0 : 1;

      const result = db
        .prepare(`
          INSERT INTO users (email, password_hash, role, first_name, last_name, phone, company_id, is_active)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `)
        .run(
          resolvedEmail,
          passwordHash,
          normalizedRole,
          resolvedFirstName,
          resolvedLastName,
          parsedPhone.value,
          resolvedCompanyId,
          activeFlag
        );

      const created = db
        .prepare(`${USER_SELECT} WHERE u.id = ?`)
        .get(Number(result.lastInsertRowid));

      recordAuditLog(db, {
        actor: req.user,
        action: AUDIT_ACTIONS.CREATE,
        entityType: AUDIT_ENTITIES.USER,
        entityId: created.id,
        entityLabel: created.email,
        summary: `${created.role}-account ${created.first_name} ${created.last_name} (${created.email}) aangemaakt.`,
        metadata: { role: created.role, company_id: created.company_id },
      });
      return res.status(201).json({ user: formatUser(created) });
    } catch (err) {
      return handleSqliteError(err, res, next);
    }
  }
);

// PUT /api/users/:id
router.put(
  '/:id',
  authenticateToken,
  authorizeRoles(ROLES.SUPERADMIN, ROLES.NOC_ADMIN),
  async (req, res, next) => {
    try {
      const id = parsePositiveInt(req.params.id);
      if (!id) {
        return res.status(400).json({ error: 'Ongeldig gebruikers-ID.' });
      }

      const db = getDb();
      const existing = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
      if (!existing) {
        return res.status(404).json({ error: 'Gebruiker niet gevonden.' });
      }

      if (existing.role === ROLES.BADGEOWNER) {
        return res.status(400).json({
          error: 'Gebruik PUT /api/badgeowners/:id om een badgeowner te wijzigen.',
        });
      }

      if (req.user.role === ROLES.NOC_ADMIN && existing.role !== ROLES.CLIENT) {
        return res.status(403).json({
          error: 'NOC Admins mogen alleen CLIENT-accounts wijzigen.',
        });
      }

      const nextRole =
        req.body?.role !== undefined
          ? (parseRequiredString(req.body.role)?.toUpperCase() ?? '')
          : existing.role;

      if (!ALL_ROLES.includes(nextRole) || nextRole === ROLES.BADGEOWNER) {
        return res.status(400).json({ error: 'Ongeldige doelrol.' });
      }

      if (req.user.role === ROLES.NOC_ADMIN && nextRole !== ROLES.CLIENT) {
        return res.status(403).json({
          error: 'NOC Admins mogen de rol van een account niet wijzigen naar een andere rol.',
        });
      }

      // Voorkom dat een beheerder per ongeluk zichzelf buitensluit (rol verlagen of deactiveren)
      if (id === req.user.id) {
        if (nextRole !== req.user.role) {
          return res.status(400).json({ error: 'Je kunt je eigen rol niet wijzigen.' });
        }
        if (req.body?.is_active === false || req.body?.is_active === 0) {
          return res.status(400).json({ error: 'Je kunt je eigen account niet deactiveren.' });
        }
      }

      const email =
        req.body?.email !== undefined
          ? (parseRequiredString(req.body.email)?.toLowerCase() ?? null)
          : existing.email;
      const firstName =
        req.body?.first_name !== undefined
          ? parseRequiredString(req.body.first_name)
          : existing.first_name;
      const lastName =
        req.body?.last_name !== undefined
          ? parseRequiredString(req.body.last_name)
          : existing.last_name;
      let phone = existing.phone;
      if (req.body?.phone !== undefined) {
        const parsedPhone = parseOptionalString(req.body.phone);
        if (!parsedPhone.valid) {
          return res.status(400).json({ error: 'Veld Telefoonnummer moet een geldige tekst zijn.' });
        }
        phone = parsedPhone.value;
      }
      const isActive =
        req.body?.is_active !== undefined
          ? req.body.is_active === true || req.body.is_active === 1
            ? 1
            : 0
          : existing.is_active;

      if (!email || !firstName || !lastName) {
        return res.status(400).json({
          error: 'Velden Voornaam, Achternaam en E-mailadres mogen niet leeg zijn.',
        });
      }
      if (!isValidEmail(email)) {
        return res.status(400).json({
          error: 'Ongeldig e-mailadres.',
        });
      }

      let resolvedCompanyId = existing.company_id;
      if (nextRole === ROLES.CLIENT) {
        if (req.body?.company_id !== undefined) {
          resolvedCompanyId = parsePositiveInt(req.body.company_id);
        }
        if (!resolvedCompanyId) {
          return res.status(400).json({
            error: 'Een CLIENT-account vereist een geldige Company.',
          });
        }
        const company = db
          .prepare('SELECT id FROM companies WHERE id = ?')
          .get(resolvedCompanyId);
        if (!company) {
          return res.status(404).json({ error: 'Opgegeven company niet gevonden.' });
        }
      } else {
        resolvedCompanyId = null;
      }

      let passwordHash = existing.password_hash;
      if (req.body?.password !== undefined && req.body.password !== '') {
        if (typeof req.body.password !== 'string' || req.body.password.length < 6) {
          return res.status(400).json({
            error: 'Wachtwoord moet minimaal 6 tekens bevatten.',
          });
        }
        passwordHash = await bcrypt.hash(req.body.password, 10);
      }

      db.prepare(`
        UPDATE users
        SET email = ?, password_hash = ?, role = ?, first_name = ?, last_name = ?,
            phone = ?, company_id = ?, is_active = ?, updated_at = datetime('now')
        WHERE id = ?
      `).run(
        email,
        passwordHash,
        nextRole,
        firstName,
        lastName,
        phone,
        resolvedCompanyId,
        isActive,
        id
      );

      const updated = db.prepare(`${USER_SELECT} WHERE u.id = ?`).get(id);
      recordAuditLog(db, {
        actor: req.user,
        action: AUDIT_ACTIONS.UPDATE,
        entityType: AUDIT_ENTITIES.USER,
        entityId: updated.id,
        entityLabel: updated.email,
        summary: `Gebruiker ${updated.first_name} ${updated.last_name} (${updated.role}) bijgewerkt.`,
        metadata: { role: updated.role, is_active: updated.is_active === 1 },
      });
      return res.json({ user: formatUser(updated) });
    } catch (err) {
      return handleSqliteError(err, res, next);
    }
  }
);

// DELETE /api/users/:id
router.delete(
  '/:id',
  authenticateToken,
  authorizeRoles(ROLES.SUPERADMIN, ROLES.NOC_ADMIN),
  (req, res, next) => {
    try {
      const id = parsePositiveInt(req.params.id);
      if (!id) {
        return res.status(400).json({ error: 'Ongeldig gebruikers-ID.' });
      }

      if (id === req.user.id) {
        return res.status(400).json({ error: 'Je kunt je eigen account niet verwijderen.' });
      }

      const db = getDb();
      const existing = db
        .prepare('SELECT id, email, role, first_name, last_name FROM users WHERE id = ?')
        .get(id);
      if (!existing) {
        return res.status(404).json({ error: 'Gebruiker niet gevonden.' });
      }

      if (req.user.role === ROLES.NOC_ADMIN && !NOC_MANAGED_ROLES.includes(existing.role)) {
        return res.status(403).json({
          error: 'NOC Admins mogen alleen clients en badgeowners verwijderen.',
        });
      }

      db.prepare('DELETE FROM users WHERE id = ?').run(id);
      recordAuditLog(db, {
        actor: req.user,
        action: AUDIT_ACTIONS.DELETE,
        entityType: AUDIT_ENTITIES.USER,
        entityId: existing.id,
        entityLabel: existing.email,
        summary: `${existing.role}-account ${existing.first_name} ${existing.last_name} (${existing.email}) verwijderd.`,
        metadata: { role: existing.role },
      });
      return res.json({ message: 'Gebruiker verwijderd.' });
    } catch (err) {
      return handleSqliteError(err, res, next);
    }
  }
);

export default router;
