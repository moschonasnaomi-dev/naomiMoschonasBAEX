/**
 * Eigen profiel-routes (`/api/profile`).
 *
 * - `GET /api/profile`: elke ingelogde gebruiker kan het eigen profiel inzien.
 *   Voor een `BADGEOWNER` worden ook de eigen badgegegevens en toegewezen serverruimtes
 *   meegestuurd (read-only).
 * - `PUT /api/profile`: gebruikers (behalve read-only `SECURITY`) mogen uitsluitend hun
 *   eigen persoonlijke velden (naam, e-mail, telefoon, wachtwoord) aanpassen.
 *   Gevoelige velden (`role`, `badge_type`, `status`, `server_room_ids`, ...) worden hard
 *   geblokkeerd met 403 Forbidden (bescherming tegen mass-assignment / privilege escalation).
 */
import express from 'express';
import bcrypt from 'bcryptjs';
import { getDb } from '../db/database.js';
import { authenticateToken, authorizeRoles, ROLES } from '../middleware/auth.js';
import {
  getBadgeOwnerById,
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

// Velden die een gebruiker NOOIT zelf mag wijzigen via PUT /api/profile
const FORBIDDEN_SELF_FIELDS = [
  'role',
  'company_id',
  'is_active',
  'badge',
  'badge_code',
  'badge_type',
  'status',
  'valid_from',
  'valid_until',
  'server_room_ids',
];

// GET /api/profile
// Geeft eigen profiel terug; voor BADGEOWNER inclusief eigen badge & toegewezen serverruimtes (read-only)
router.get('/', authenticateToken, (req, res, next) => {
  try {
    const db = getDb();

    if (req.user.role === ROLES.BADGEOWNER) {
      const profile = getBadgeOwnerById(db, req.user.id);
      if (!profile) {
        return res.status(404).json({ error: 'Profiel niet gevonden.' });
      }
      return res.json({ profile });
    }

    return res.json({ profile: req.user });
  } catch (err) {
    return next(err);
  }
});

// PUT /api/profile
// Badgeowners (en overige ingelogde gebruikers behalve SECURITY) mogen uitsluitend hun eigen persoonlijke gegevens aanpassen
router.put(
  '/',
  authenticateToken,
  authorizeRoles(ROLES.SUPERADMIN, ROLES.NOC_ADMIN, ROLES.CLIENT, ROLES.BADGEOWNER),
  async (req, res, next) => {
  try {
    const body = req.body ?? {};

    // Blokkeer pogingen tot privilege escalation of zelf aanpassen van badge-/toegangsrechten
    const attemptedForbidden = FORBIDDEN_SELF_FIELDS.filter((field) =>
      Object.prototype.hasOwnProperty.call(body, field)
    );
    if (attemptedForbidden.length > 0) {
      return res.status(403).json({
        error: `Niet toegestaan om deze velden zelf te wijzigen: ${attemptedForbidden.join(', ')}.`,
        }
      );
    }

    const db = getDb();
    const existing = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
    if (!existing) {
      return res.status(404).json({ error: 'Gebruiker niet gevonden.' });
    }

    const firstName =
      body.first_name !== undefined ? parseRequiredString(body.first_name) : existing.first_name;
    const lastName =
      body.last_name !== undefined ? parseRequiredString(body.last_name) : existing.last_name;
    const email =
      body.email !== undefined
        ? (parseRequiredString(body.email)?.toLowerCase() ?? null)
        : existing.email;
    let phone = existing.phone;
    if (body.phone !== undefined) {
      const parsedPhone = parseOptionalString(body.phone);
      if (!parsedPhone.valid) {
        return res.status(400).json({ error: 'Veld Telefoonnummer moet een geldige tekst zijn.' });
      }
      phone = parsedPhone.value;
    }

    if (!firstName || !lastName || !email) {
      return res.status(400).json({
        error: 'Velden Voornaam, Achternaam en E-mailadres mogen niet leeg zijn.',
      });
    }
    if (!isValidEmail(email)) {
      return res.status(400).json({
        error: 'Ongeldig e-mailadres.',
      });
    }

    let passwordHash = existing.password_hash;
    if (body.new_password !== undefined && body.new_password !== '') {
      if (typeof body.current_password !== 'string' || !body.current_password) {
        return res.status(400).json({
          error: 'Huidig wachtwoord is verplicht bij het wijzigen van het wachtwoord.',
        });
      }
      const matches = await bcrypt.compare(body.current_password, existing.password_hash);
      if (!matches) {
        return res.status(400).json({ error: 'Huidig wachtwoord is onjuist.' });
      }
      if (typeof body.new_password !== 'string' || body.new_password.length < 6) {
        return res.status(400).json({
          error: 'Nieuw wachtwoord moet minimaal 6 tekens bevatten.',
        });
      }
      passwordHash = await bcrypt.hash(body.new_password, 10);
    }

    db.prepare(`
      UPDATE users
      SET first_name = ?, last_name = ?, email = ?, phone = ?, password_hash = ?,
          updated_at = datetime('now')
      WHERE id = ?
    `).run(firstName, lastName, email, phone, passwordHash, req.user.id);

    // Leg profielwijziging vast in het auditlogboek (bewaar enkel of wachtwoord wijzigde, nooit de waarde)
    const passwordChanged = Boolean(body.new_password !== undefined && body.new_password !== '');
    recordAuditLog(db, {
      actor: { ...req.user, email },
      action: AUDIT_ACTIONS.UPDATE_PROFILE,
      entityType: AUDIT_ENTITIES.PROFILE,
      entityId: req.user.id,
      entityLabel: email,
      summary: passwordChanged
        ? `Eigen profielgegevens en wachtwoord bijgewerkt door ${firstName} ${lastName}.`
        : `Eigen profielgegevens bijgewerkt door ${firstName} ${lastName}.`,
      metadata: { password_changed: passwordChanged },
    });

    if (req.user.role === ROLES.BADGEOWNER) {
      const profile = getBadgeOwnerById(db, req.user.id);
      return res.json({ profile });
    }

    const updated = db
      .prepare(`
        SELECT u.id, u.email, u.role, u.first_name, u.last_name, u.phone,
               u.company_id, c.name AS company_name
        FROM users u
        LEFT JOIN companies c ON c.id = u.company_id
        WHERE u.id = ?
      `)
      .get(req.user.id);

    return res.json({ profile: updated });
  } catch (err) {
    return handleSqliteError(err, res, next);
  }
});

export default router;
