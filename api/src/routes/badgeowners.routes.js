/**
 * Badgeowner- en badgebeheer-routes (`/api/badgeowners`).
 *
 * Elke badgeowner bestaat uit 3 gekoppelde tabellen: `users` (rol BADGEOWNER),
 * `badges` (1-op-1 fysieke badge) en `badge_server_rooms` (M-op-N toegangsrechten).
 * Daarom verlopen aanmaken en bijwerken via expliciete SQLite-transacties (`BEGIN`/`COMMIT`/`ROLLBACK`).
 *
 * Autorisatie & tenant-isolatie:
 * - `SUPERADMIN` & `NOC_ADMIN`: volledig beheer over badgeowners van alle bedrijven.
 * - `CLIENT`: volledig beheer, maar uitsluitend voor badgeowners en serverruimtes van het EIGEN bedrijf.
 * - `SECURITY`: uitsluitend leesrechten (`GET`); alle mutaties worden geblokkeerd met 403.
 * - `BADGEOWNER`: geen toegang tot deze endpoints (gebruikt `/api/profile`).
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
  isValidIsoDate,
  normalizeIsoDate,
  generateBadgeCode,
  getBadgeOwnerById,
  listBadgeOwners,
  replaceBadgeServerRooms,
  handleSqliteError,
} from '../utils/badge.helpers.js';
import {
  recordAuditLog,
  AUDIT_ACTIONS,
  AUDIT_ENTITIES,
} from '../utils/audit.helpers.js';

const router = express.Router();

const VALID_BADGE_TYPES = ['PERMANENT', 'TEMPORARY'];
const VALID_BADGE_STATUSES = ['ACTIVE', 'INACTIVE', 'REVOKED'];

// GET /api/badgeowners
// SUPERADMIN, NOC_ADMIN, SECURITY zien alle badgeowners (filterbaar)
// CLIENT ziet uitsluitend badgeowners binnen eigen company
router.get(
  '/',
  authenticateToken,
  authorizeRoles(ROLES.SUPERADMIN, ROLES.NOC_ADMIN, ROLES.SECURITY, ROLES.CLIENT),
  (req, res, next) => {
    try {
      const db = getDb();
      let companyId = null;

      if (req.user.role === ROLES.CLIENT) {
        companyId = req.user.company_id;
      } else if (req.query.company_id !== undefined && req.query.company_id !== '') {
        companyId = parsePositiveInt(req.query.company_id);
        if (!companyId) {
          return res.status(400).json({ error: 'Ongeldige Company-parameter.' });
        }
      }

      const search = typeof req.query.search === 'string' ? req.query.search : null;
      const status = typeof req.query.status === 'string' ? req.query.status : null;

      const badgeowners = listBadgeOwners(db, { companyId, search, status });
      return res.json({ badgeowners });
    } catch (err) {
      return next(err);
    }
  }
);

// GET /api/badgeowners/:id
router.get(
  '/:id',
  authenticateToken,
  authorizeRoles(ROLES.SUPERADMIN, ROLES.NOC_ADMIN, ROLES.SECURITY, ROLES.CLIENT),
  (req, res, next) => {
    try {
      const id = parsePositiveInt(req.params.id);
      if (!id) {
        return res.status(400).json({ error: 'Ongeldig badgeowner-ID.' });
      }

      const db = getDb();
      const badgeowner = getBadgeOwnerById(db, id);
      if (!badgeowner) {
        return res.status(404).json({ error: 'Badgeowner niet gevonden.' });
      }

      if (req.user.role === ROLES.CLIENT && badgeowner.company_id !== req.user.company_id) {
        return res.status(403).json({
          error: 'Geen toegang tot badgeowners van een ander bedrijf.',
        });
      }

      return res.json({ badgeowner });
    } catch (err) {
      return next(err);
    }
  }
);

// POST /api/badgeowners
// SUPERADMIN, NOC_ADMIN en CLIENT (uitsluitend binnen eigen company)
// SECURITY en BADGEOWNER krijgen 403
router.post(
  '/',
  authenticateToken,
  authorizeRoles(ROLES.SUPERADMIN, ROLES.NOC_ADMIN, ROLES.CLIENT),
  async (req, res, next) => {
    try {
      const {
        email,
        password,
        first_name,
        last_name,
        phone,
        company_id,
        badge_code,
        badge_type = 'PERMANENT',
        status = 'ACTIVE',
        valid_from,
        valid_until,
        server_room_ids = [],
      } = req.body ?? {};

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

      // CLIENT mag nooit een badgeowner voor een ander bedrijf aanmaken;
      // company_id wordt hard vastgezet op req.user.company_id uit het geverifieerde JWT/DB-profiel
      let resolvedCompanyId;
      if (req.user.role === ROLES.CLIENT) {
        if (
          company_id !== undefined &&
          company_id !== null &&
          company_id !== '' &&
          parsePositiveInt(company_id) !== req.user.company_id
        ) {
          return res.status(403).json({
            error: 'Clients mogen uitsluitend badgeowners aanmaken binnen hun eigen bedrijf.',
          });
        }
        resolvedCompanyId = req.user.company_id;
      } else {
        resolvedCompanyId = parsePositiveInt(company_id);
        if (!resolvedCompanyId) {
          return res.status(400).json({
            error: 'Een geldige Company is verplicht.',
          });
        }
      }

      const db = getDb();
      const company = db
        .prepare('SELECT id, name FROM companies WHERE id = ?')
        .get(resolvedCompanyId);
      if (!company) {
        return res.status(404).json({ error: 'Opgegeven company niet gevonden.' });
      }

      const normalizedBadgeType = String(badge_type).trim().toUpperCase();
      if (!VALID_BADGE_TYPES.includes(normalizedBadgeType)) {
        return res.status(400).json({
          error: `Ongeldig Type badge. Kies uit: ${VALID_BADGE_TYPES.join(', ')}.`,
        });
      }

      const normalizedStatus = String(status).trim().toUpperCase();
      if (!VALID_BADGE_STATUSES.includes(normalizedStatus)) {
        return res.status(400).json({
          error: `Ongeldige Badge-status. Kies uit: ${VALID_BADGE_STATUSES.join(', ')}.`,
        });
      }

      let resolvedValidFrom = new Date().toISOString();
      if (valid_from !== undefined && valid_from !== null && valid_from !== '') {
        if (!isValidIsoDate(valid_from)) {
          return res.status(400).json({ error: 'Ongeldige datum voor Geldig vanaf.' });
        }
        resolvedValidFrom = normalizeIsoDate(valid_from);
      }

      // Tijdelijke badges vereisen altijd een geldige einddatum na de startdatum;
      // permanente badges hebben altijd valid_until = null (ook afgedwongen door CHECK in schema.sql)
      let resolvedValidUntil = null;
      if (normalizedBadgeType === 'TEMPORARY') {
        if (!isValidIsoDate(valid_until)) {
          return res.status(400).json({
            error: 'Voor een tijdelijke badge (TEMPORARY) is een geldige datum voor Geldig tot (einddatum) verplicht.',
          });
        }
        resolvedValidUntil = normalizeIsoDate(valid_until);
        if (Date.parse(resolvedValidUntil) <= Date.parse(resolvedValidFrom)) {
          return res.status(400).json({
            error: 'Geldig tot (einddatum) moet na Geldig vanaf liggen.',
          });
        }
      }

      const resolvedBadgeCode =
        typeof badge_code === 'string' && badge_code.trim()
          ? badge_code.trim().toUpperCase()
          : generateBadgeCode(company.name);

      const passwordHash = await bcrypt.hash(password, 10);

      // Transactie: maak user + badge + serverruimte-koppelingen atomisch aan.
      // Als bijvoorbeeld een serverruimte niet bij het bedrijf hoort (403), rolt ROLLBACK ook de user/badge terug.
      let newUserId;
      db.exec('BEGIN');
      try {
        const userResult = db
          .prepare(`
            INSERT INTO users (email, password_hash, role, first_name, last_name, phone, company_id, is_active)
            VALUES (?, ?, 'BADGEOWNER', ?, ?, ?, ?, 1)
          `)
          .run(
            resolvedEmail,
            passwordHash,
            resolvedFirstName,
            resolvedLastName,
            parsedPhone.value,
            resolvedCompanyId
          );

        newUserId = Number(userResult.lastInsertRowid);

        const badgeResult = db
          .prepare(`
            INSERT INTO badges (user_id, badge_code, badge_type, status, valid_from, valid_until, created_by)
            VALUES (?, ?, ?, ?, ?, ?, ?)
          `)
          .run(
            newUserId,
            resolvedBadgeCode,
            normalizedBadgeType,
            normalizedStatus,
            resolvedValidFrom,
            resolvedValidUntil,
            req.user.id
          );

        const newBadgeId = Number(badgeResult.lastInsertRowid);

        if (server_room_ids !== undefined) {
          replaceBadgeServerRooms(db, {
            badgeId: newBadgeId,
            ownerCompanyId: resolvedCompanyId,
            serverRoomIds: server_room_ids,
            grantedBy: req.user.id,
          });
        }

        db.exec('COMMIT');
      } catch (txErr) {
        db.exec('ROLLBACK');
        throw txErr;
      }

      const created = getBadgeOwnerById(db, newUserId);
      recordAuditLog(db, {
        actor: req.user,
        action: AUDIT_ACTIONS.CREATE,
        entityType: AUDIT_ENTITIES.BADGEOWNER,
        entityId: created.id,
        entityLabel: created.badge?.badge_code ?? created.email,
        summary: `${normalizedBadgeType === 'TEMPORARY' ? 'Tijdelijke' : 'Langdurige'} badge ${created.badge?.badge_code} aangemaakt voor ${created.first_name} ${created.last_name} (${company.name}).`,
        metadata: {
          badge_type: normalizedBadgeType,
          status: normalizedStatus,
          company_id: resolvedCompanyId,
          server_room_codes: created.server_rooms.map((r) => r.code),
        },
      });
      return res.status(201).json({ badgeowner: created });
    } catch (err) {
      return handleSqliteError(err, res, next);
    }
  }
);

// PUT /api/badgeowners/:id
router.put(
  '/:id',
  authenticateToken,
  authorizeRoles(ROLES.SUPERADMIN, ROLES.NOC_ADMIN, ROLES.CLIENT),
  async (req, res, next) => {
    try {
      const id = parsePositiveInt(req.params.id);
      if (!id) {
        return res.status(400).json({ error: 'Ongeldig badgeowner-ID.' });
      }

      const db = getDb();
      const existingUser = db
        .prepare("SELECT * FROM users WHERE id = ? AND role = 'BADGEOWNER'")
        .get(id);
      if (!existingUser) {
        return res.status(404).json({ error: 'Badgeowner niet gevonden.' });
      }

      if (req.user.role === ROLES.CLIENT && existingUser.company_id !== req.user.company_id) {
        return res.status(403).json({
          error: 'Clients mogen uitsluitend badgeowners binnen hun eigen bedrijf wijzigen.',
        });
      }

      const existingBadge = db.prepare('SELECT * FROM badges WHERE user_id = ?').get(id);
      if (!existingBadge) {
        return res.status(404).json({ error: 'Badge van deze badgeowner niet gevonden.' });
      }

      let resolvedCompanyId = existingUser.company_id;
      if (req.body?.company_id !== undefined) {
        const nextCompanyId = parsePositiveInt(req.body.company_id);
        if (!nextCompanyId) {
          return res.status(400).json({ error: 'Ongeldige Company.' });
        }
        if (req.user.role === ROLES.CLIENT && nextCompanyId !== req.user.company_id) {
          return res.status(403).json({
            error: 'Clients mogen het bedrijf van een badgeowner niet wijzigen.',
          });
        }
        const company = db.prepare('SELECT id FROM companies WHERE id = ?').get(nextCompanyId);
        if (!company) {
          return res.status(404).json({ error: 'Opgegeven company niet gevonden.' });
        }
        resolvedCompanyId = nextCompanyId;
      }

      const email =
        req.body?.email !== undefined
          ? (parseRequiredString(req.body.email)?.toLowerCase() ?? null)
          : existingUser.email;
      const firstName =
        req.body?.first_name !== undefined
          ? parseRequiredString(req.body.first_name)
          : existingUser.first_name;
      const lastName =
        req.body?.last_name !== undefined
          ? parseRequiredString(req.body.last_name)
          : existingUser.last_name;
      let phone = existingUser.phone;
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
          : existingUser.is_active;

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

      let passwordHash = existingUser.password_hash;
      if (req.body?.password !== undefined && req.body.password !== '') {
        if (typeof req.body.password !== 'string' || req.body.password.length < 6) {
          return res.status(400).json({
            error: 'Wachtwoord moet minimaal 6 tekens bevatten.',
          });
        }
        passwordHash = await bcrypt.hash(req.body.password, 10);
      }

      const badgeCode =
        req.body?.badge_code !== undefined
          ? (parseRequiredString(req.body.badge_code)?.toUpperCase() ?? null)
          : existingBadge.badge_code;
      const badgeType =
        req.body?.badge_type !== undefined
          ? (parseRequiredString(req.body.badge_type)?.toUpperCase() ?? '')
          : existingBadge.badge_type;
      const badgeStatus =
        req.body?.status !== undefined
          ? (parseRequiredString(req.body.status)?.toUpperCase() ?? '')
          : existingBadge.status;

      if (!badgeCode) {
        return res.status(400).json({ error: 'Badge-code mag niet leeg zijn.' });
      }
      if (!VALID_BADGE_TYPES.includes(badgeType)) {
        return res.status(400).json({
          error: `Ongeldig Type badge. Kies uit: ${VALID_BADGE_TYPES.join(', ')}.`,
        });
      }
      if (!VALID_BADGE_STATUSES.includes(badgeStatus)) {
        return res.status(400).json({
          error: `Ongeldige Badge-status. Kies uit: ${VALID_BADGE_STATUSES.join(', ')}.`,
        });
      }

      let validFrom = existingBadge.valid_from;
      if (req.body?.valid_from !== undefined && req.body.valid_from !== null && req.body.valid_from !== '') {
        if (!isValidIsoDate(req.body.valid_from)) {
          return res.status(400).json({ error: 'Ongeldige datum voor Geldig vanaf.' });
        }
        validFrom = normalizeIsoDate(req.body.valid_from);
      }

      let validUntil = existingBadge.valid_until;
      if (badgeType === 'PERMANENT') {
        validUntil = null;
      } else {
        if (req.body?.valid_until !== undefined) {
          if (!isValidIsoDate(req.body.valid_until)) {
            return res.status(400).json({
              error: 'Voor een tijdelijke badge (TEMPORARY) is een geldige datum voor Geldig tot (einddatum) verplicht.',
            });
          }
          validUntil = normalizeIsoDate(req.body.valid_until);
        } else if (!validUntil) {
          return res.status(400).json({
            error: 'Voor een tijdelijke badge (TEMPORARY) is een geldige datum voor Geldig tot (einddatum) verplicht.',
          });
        }
        if (Date.parse(validUntil) <= Date.parse(validFrom)) {
          return res.status(400).json({
            error: 'Geldig tot (einddatum) moet na Geldig vanaf liggen.',
          });
        }
      }

      // Transactie: werk gebruiker, badge en serverruimte-koppelingen consistent bij
      db.exec('BEGIN');
      try {
        db.prepare(`
          UPDATE users
          SET email = ?, password_hash = ?, first_name = ?, last_name = ?,
              phone = ?, company_id = ?, is_active = ?, updated_at = datetime('now')
          WHERE id = ?
        `).run(
          email,
          passwordHash,
          firstName,
          lastName,
          phone,
          resolvedCompanyId,
          isActive,
          id
        );

        db.prepare(`
          UPDATE badges
          SET badge_code = ?, badge_type = ?, status = ?, valid_from = ?, valid_until = ?,
              updated_at = datetime('now')
          WHERE id = ?
        `).run(badgeCode, badgeType, badgeStatus, validFrom, validUntil, existingBadge.id);

        if (req.body?.server_room_ids !== undefined) {
          replaceBadgeServerRooms(db, {
            badgeId: existingBadge.id,
            ownerCompanyId: resolvedCompanyId,
            serverRoomIds: req.body.server_room_ids,
            grantedBy: req.user.id,
          });
        } else if (resolvedCompanyId !== existingUser.company_id) {
          // Bij bedrijfswissel worden serverruimtes van het oude bedrijf direct ingetrokken
          db.prepare('DELETE FROM badge_server_rooms WHERE badge_id = ?').run(existingBadge.id);
        }

        db.exec('COMMIT');
      } catch (txErr) {
        db.exec('ROLLBACK');
        throw txErr;
      }

      const updated = getBadgeOwnerById(db, id);
      // Classificeer de audit-actie specifieker dan 'UPDATE' bij intrekken (Noodstop) of verlengen,
      // en schrijf pas ná COMMIT weg zodat mislukte transacties nooit in het auditlogboek belanden
      const isRevokedNow = existingBadge.status !== 'REVOKED' && badgeStatus === 'REVOKED';
      const isExtendedNow =
        badgeType === 'TEMPORARY' &&
        existingBadge.valid_until &&
        validUntil &&
        Date.parse(validUntil) > Date.parse(existingBadge.valid_until);

      const action = isRevokedNow
        ? AUDIT_ACTIONS.REVOKE_BADGE
        : isExtendedNow
          ? AUDIT_ACTIONS.EXTEND_BADGE
          : AUDIT_ACTIONS.UPDATE;

      const summary = isRevokedNow
        ? `Badge ${updated.badge?.badge_code} (${updated.first_name} ${updated.last_name}) ingetrokken (REVOKED).`
        : isExtendedNow
          ? `Tijdelijke badge ${updated.badge?.badge_code} (${updated.first_name} ${updated.last_name}) verlengd tot ${validUntil.slice(0, 10)}.`
          : `Badgeowner ${updated.first_name} ${updated.last_name} (${updated.badge?.badge_code}) bijgewerkt.`;

      recordAuditLog(db, {
        actor: req.user,
        action,
        entityType: AUDIT_ENTITIES.BADGEOWNER,
        entityId: updated.id,
        entityLabel: updated.badge?.badge_code ?? updated.email,
        summary,
        metadata: {
          previous_status: existingBadge.status,
          new_status: badgeStatus,
          badge_type: badgeType,
          is_active: isActive === 1,
          valid_until: validUntil,
        },
      });
      return res.json({ badgeowner: updated });
    } catch (err) {
      return handleSqliteError(err, res, next);
    }
  }
);

// PUT /api/badgeowners/:id/server-rooms
// Wijst serverruimtes toe aan een badgeowner (veel-op-veel).
// Controleert hard op de backend dat elke serverruimte van het bedrijf van de badgeowner is.
router.put(
  '/:id/server-rooms',
  authenticateToken,
  authorizeRoles(ROLES.SUPERADMIN, ROLES.NOC_ADMIN, ROLES.CLIENT),
  (req, res, next) => {
    try {
      const id = parsePositiveInt(req.params.id);
      if (!id) {
        return res.status(400).json({ error: 'Ongeldig badgeowner-ID.' });
      }

      const db = getDb();
      const existingUser = db
        .prepare("SELECT id, company_id FROM users WHERE id = ? AND role = 'BADGEOWNER'")
        .get(id);
      if (!existingUser) {
        return res.status(404).json({ error: 'Badgeowner niet gevonden.' });
      }

      if (req.user.role === ROLES.CLIENT && existingUser.company_id !== req.user.company_id) {
        return res.status(403).json({
          error: 'Clients mogen uitsluitend serverruimtes toewijzen aan badgeowners binnen hun eigen bedrijf.',
        });
      }

      const existingBadge = db.prepare('SELECT id FROM badges WHERE user_id = ?').get(id);
      if (!existingBadge) {
        return res.status(404).json({ error: 'Badge van deze badgeowner niet gevonden.' });
      }

      const { server_room_ids } = req.body ?? {};

      db.exec('BEGIN');
      try {
        replaceBadgeServerRooms(db, {
          badgeId: existingBadge.id,
          ownerCompanyId: existingUser.company_id,
          serverRoomIds: server_room_ids,
          grantedBy: req.user.id,
        });
        db.exec('COMMIT');
      } catch (txErr) {
        db.exec('ROLLBACK');
        throw txErr;
      }

      const updated = getBadgeOwnerById(db, id);
      const roomCodes = updated.server_rooms.map((r) => r.code);
      recordAuditLog(db, {
        actor: req.user,
        action: AUDIT_ACTIONS.ASSIGN_ROOMS,
        entityType: AUDIT_ENTITIES.BADGEOWNER,
        entityId: updated.id,
        entityLabel: updated.badge?.badge_code ?? updated.email,
        summary:
          roomCodes.length > 0
            ? `Serverruimtes bijgewerkt voor ${updated.first_name} ${updated.last_name} (${updated.badge?.badge_code}): ${roomCodes.join(', ')}.`
            : `Alle serverruimte-toewijzingen ingetrokken voor ${updated.first_name} ${updated.last_name} (${updated.badge?.badge_code}).`,
        metadata: {
          server_room_codes: roomCodes,
          room_count: roomCodes.length,
        },
      });
      return res.json({ badgeowner: updated });
    } catch (err) {
      return handleSqliteError(err, res, next);
    }
  }
);

// DELETE /api/badgeowners/:id
router.delete(
  '/:id',
  authenticateToken,
  authorizeRoles(ROLES.SUPERADMIN, ROLES.NOC_ADMIN, ROLES.CLIENT),
  (req, res, next) => {
    try {
      const id = parsePositiveInt(req.params.id);
      if (!id) {
        return res.status(400).json({ error: 'Ongeldig badgeowner-ID.' });
      }

      const db = getDb();
      const existingUser = db
        .prepare(`
          SELECT u.id, u.email, u.first_name, u.last_name, u.company_id,
                 b.badge_code
          FROM users u
          LEFT JOIN badges b ON b.user_id = u.id
          WHERE u.id = ? AND u.role = 'BADGEOWNER'
        `)
        .get(id);
      if (!existingUser) {
        return res.status(404).json({ error: 'Badgeowner niet gevonden.' });
      }

      if (req.user.role === ROLES.CLIENT && existingUser.company_id !== req.user.company_id) {
        return res.status(403).json({
          error: 'Clients mogen uitsluitend badgeowners binnen hun eigen bedrijf verwijderen.',
        });
      }

      db.prepare('DELETE FROM users WHERE id = ?').run(id);
      recordAuditLog(db, {
        actor: req.user,
        action: AUDIT_ACTIONS.DELETE,
        entityType: AUDIT_ENTITIES.BADGEOWNER,
        entityId: existingUser.id,
        entityLabel: existingUser.badge_code ?? existingUser.email,
        summary: `Badgeowner ${existingUser.first_name} ${existingUser.last_name} (${existingUser.badge_code ?? existingUser.email}) verwijderd.`,
        metadata: { company_id: existingUser.company_id },
      });
      return res.json({ message: 'Badgeowner en bijbehorende badge verwijderd.' });
    } catch (err) {
      return handleSqliteError(err, res, next);
    }
  }
);

export default router;
