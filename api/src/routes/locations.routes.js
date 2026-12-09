/**
 * Locatie- en infrastructuurroutes voor de 3-laags hiërarchie:
 *   Datacenters (`/api/datacenters`) -> Zalen (`/api/halls`) -> Serverruimtes (`/api/server-rooms`)
 *
 * Autorisatieregels:
 * - Datacenters & Zalen: uitsluitend `SUPERADMIN` (volledig CRUD).
 * - Serverruimtes:
 *   - `SUPERADMIN`: volledig CRUD + toewijzen van een ruimte aan een klantbedrijf.
 *   - `NOC_ADMIN`: alleen lezen (nodig om bij badgeowner-beheer geldige ruimtes te kiezen).
 *   - `CLIENT`: alleen lezen van serverruimtes die bij het eigen bedrijf horen (tenant-isolatie).
 * - `GET /api/server-rooms/:id/badges`: voedt de klikbare cage-inspectie op de plattegrond.
 */
import express from 'express';
import { getDb } from '../db/database.js';
import { authenticateToken, authorizeRoles, ROLES } from '../middleware/auth.js';
import {
  parsePositiveInt,
  parseRequiredString,
  parseOptionalString,
  handleSqliteError,
  computeEffectiveBadgeStatus,
} from '../utils/badge.helpers.js';
import {
  recordAuditLog,
  AUDIT_ACTIONS,
  AUDIT_ENTITIES,
} from '../utils/audit.helpers.js';

export const datacentersRouter = express.Router();
export const hallsRouter = express.Router();
export const serverRoomsRouter = express.Router();

// ============================================================================
// DATACENTERS (/api/datacenters)
// ============================================================================

datacentersRouter.get(
  '/',
  authenticateToken,
  authorizeRoles(ROLES.SUPERADMIN),
  (_req, res, next) => {
    try {
      const db = getDb();
      const rows = db
        .prepare(`
          SELECT d.*,
                 (SELECT COUNT(*) FROM halls h WHERE h.datacenter_id = d.id) AS hall_count,
                 (SELECT COUNT(*) FROM server_rooms sr
                  INNER JOIN halls h ON h.id = sr.hall_id
                  WHERE h.datacenter_id = d.id) AS server_room_count
          FROM datacenters d
          ORDER BY d.code
        `)
        .all();

      return res.json({ datacenters: rows });
    } catch (err) {
      return next(err);
    }
  }
);

datacentersRouter.get(
  '/:id',
  authenticateToken,
  authorizeRoles(ROLES.SUPERADMIN),
  (req, res, next) => {
    try {
      const id = parsePositiveInt(req.params.id);
      if (!id) {
        return res.status(400).json({ error: 'Ongeldig datacenter-ID.' });
      }

      const db = getDb();
      const datacenter = db.prepare('SELECT * FROM datacenters WHERE id = ?').get(id);
      if (!datacenter) {
        return res.status(404).json({ error: 'Datacenter niet gevonden.' });
      }

      const halls = db
        .prepare('SELECT * FROM halls WHERE datacenter_id = ? ORDER BY code')
        .all(id);

      return res.json({ datacenter: { ...datacenter, halls } });
    } catch (err) {
      return next(err);
    }
  }
);

datacentersRouter.post(
  '/',
  authenticateToken,
  authorizeRoles(ROLES.SUPERADMIN),
  (req, res, next) => {
    try {
      const name = parseRequiredString(req.body?.name);
      const code = parseRequiredString(req.body?.code)?.toUpperCase() ?? null;
      const city = parseRequiredString(req.body?.city);
      const country = parseRequiredString(req.body?.country);
      const address = parseRequiredString(req.body?.address);
      if (!name || !code || !city || !country || !address) {
        return res.status(400).json({
          error: 'Velden Code, Naam, Stad, Land en Adres zijn verplicht.',
        });
      }

      const db = getDb();
      const result = db
        .prepare(`
          INSERT INTO datacenters (name, code, city, country, address)
          VALUES (?, ?, ?, ?, ?)
        `)
        .run(name, code, city, country, address);

      const created = db
        .prepare('SELECT * FROM datacenters WHERE id = ?')
        .get(Number(result.lastInsertRowid));

      recordAuditLog(db, {
        actor: req.user,
        action: AUDIT_ACTIONS.CREATE,
        entityType: AUDIT_ENTITIES.DATACENTER,
        entityId: created.id,
        entityLabel: created.code,
        summary: `Datacenter ${created.name} (${created.code}) aangemaakt in ${created.city}.`,
      });
      return res.status(201).json({ datacenter: created });
    } catch (err) {
      return handleSqliteError(err, res, next);
    }
  }
);

datacentersRouter.put(
  '/:id',
  authenticateToken,
  authorizeRoles(ROLES.SUPERADMIN),
  (req, res, next) => {
    try {
      const id = parsePositiveInt(req.params.id);
      if (!id) {
        return res.status(400).json({ error: 'Ongeldig datacenter-ID.' });
      }

      const db = getDb();
      const existing = db.prepare('SELECT * FROM datacenters WHERE id = ?').get(id);
      if (!existing) {
        return res.status(404).json({ error: 'Datacenter niet gevonden.' });
      }

      const name =
        req.body?.name !== undefined ? parseRequiredString(req.body.name) : existing.name;
      const code =
        req.body?.code !== undefined
          ? (parseRequiredString(req.body.code)?.toUpperCase() ?? null)
          : existing.code;
      const city =
        req.body?.city !== undefined ? parseRequiredString(req.body.city) : existing.city;
      const country =
        req.body?.country !== undefined ? parseRequiredString(req.body.country) : existing.country;
      const address =
        req.body?.address !== undefined ? parseRequiredString(req.body.address) : existing.address;

      if (!name || !code || !city || !country || !address) {
        return res.status(400).json({
          error: 'Velden Code, Naam, Stad, Land en Adres mogen niet leeg zijn.',
        });
      }

      db.prepare(`
        UPDATE datacenters
        SET name = ?, code = ?, city = ?, country = ?, address = ?, updated_at = datetime('now')
        WHERE id = ?
      `).run(name, code, city, country, address, id);

      const updated = db.prepare('SELECT * FROM datacenters WHERE id = ?').get(id);
      recordAuditLog(db, {
        actor: req.user,
        action: AUDIT_ACTIONS.UPDATE,
        entityType: AUDIT_ENTITIES.DATACENTER,
        entityId: updated.id,
        entityLabel: updated.code,
        summary: `Datacenter ${updated.name} (${updated.code}) bijgewerkt.`,
      });
      return res.json({ datacenter: updated });
    } catch (err) {
      return handleSqliteError(err, res, next);
    }
  }
);

datacentersRouter.delete(
  '/:id',
  authenticateToken,
  authorizeRoles(ROLES.SUPERADMIN),
  (req, res, next) => {
    try {
      const id = parsePositiveInt(req.params.id);
      if (!id) {
        return res.status(400).json({ error: 'Ongeldig datacenter-ID.' });
      }

      const db = getDb();
      const existing = db.prepare('SELECT id, code, name FROM datacenters WHERE id = ?').get(id);
      if (!existing) {
        return res.status(404).json({ error: 'Datacenter niet gevonden.' });
      }
      db.prepare('DELETE FROM datacenters WHERE id = ?').run(id);
      recordAuditLog(db, {
        actor: req.user,
        action: AUDIT_ACTIONS.DELETE,
        entityType: AUDIT_ENTITIES.DATACENTER,
        entityId: existing.id,
        entityLabel: existing.code,
        summary: `Datacenter ${existing.name} (${existing.code}) verwijderd.`,
      });

      return res.json({ message: 'Datacenter verwijderd.' });
    } catch (err) {
      return handleSqliteError(err, res, next);
    }
  }
);

// ============================================================================
// HALLS / ZALEN (/api/halls)
// ============================================================================

hallsRouter.get(
  '/',
  authenticateToken,
  authorizeRoles(ROLES.SUPERADMIN),
  (req, res, next) => {
    try {
      const db = getDb();
      const conditions = [];
      const params = [];

      if (req.query.datacenter_id !== undefined) {
        const dcId = parsePositiveInt(req.query.datacenter_id);
        if (!dcId) {
          return res.status(400).json({ error: 'Ongeldige Datacenter-parameter.' });
        }
        conditions.push('h.datacenter_id = ?');
        params.push(dcId);
      }

      const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
      const rows = db
        .prepare(`
          SELECT h.*,
                 d.name AS datacenter_name, d.code AS datacenter_code, d.city AS datacenter_city,
                 (SELECT COUNT(*) FROM server_rooms sr WHERE sr.hall_id = h.id) AS server_room_count
          FROM halls h
          INNER JOIN datacenters d ON d.id = h.datacenter_id
          ${whereClause}
          ORDER BY d.code, h.code
        `)
        .all(...params);

      return res.json({ halls: rows });
    } catch (err) {
      return next(err);
    }
  }
);

hallsRouter.get(
  '/:id',
  authenticateToken,
  authorizeRoles(ROLES.SUPERADMIN),
  (req, res, next) => {
    try {
      const id = parsePositiveInt(req.params.id);
      if (!id) {
        return res.status(400).json({ error: 'Ongeldig zaal-ID.' });
      }

      const db = getDb();
      const hall = db
        .prepare(`
          SELECT h.*, d.name AS datacenter_name, d.code AS datacenter_code
          FROM halls h
          INNER JOIN datacenters d ON d.id = h.datacenter_id
          WHERE h.id = ?
        `)
        .get(id);

      if (!hall) {
        return res.status(404).json({ error: 'Zaal niet gevonden.' });
      }

      const serverRooms = db
        .prepare(`
          SELECT sr.*, c.name AS company_name
          FROM server_rooms sr
          LEFT JOIN companies c ON c.id = sr.company_id
          WHERE sr.hall_id = ?
          ORDER BY sr.code
        `)
        .all(id);

      return res.json({ hall: { ...hall, server_rooms: serverRooms } });
    } catch (err) {
      return next(err);
    }
  }
);

hallsRouter.post(
  '/',
  authenticateToken,
  authorizeRoles(ROLES.SUPERADMIN),
  (req, res, next) => {
    try {
      const { datacenter_id, floor } = req.body ?? {};
      const dcId = parsePositiveInt(datacenter_id);
      const name = parseRequiredString(req.body?.name);
      const code = parseRequiredString(req.body?.code)?.toUpperCase() ?? null;
      const parsedFloor = parseOptionalString(floor);

      if (!dcId || !name || !code) {
        return res.status(400).json({
          error: 'Velden Datacenter, Zaalcode en Naam zijn verplicht.',
        });
      }
      if (!parsedFloor.valid) {
        return res.status(400).json({ error: 'Veld Verdieping moet een geldige tekst zijn.' });
      }

      const db = getDb();
      const dc = db.prepare('SELECT id FROM datacenters WHERE id = ?').get(dcId);
      if (!dc) {
        return res.status(404).json({ error: 'Opgegeven datacenter niet gevonden.' });
      }

      const result = db
        .prepare(`
          INSERT INTO halls (datacenter_id, name, code, floor)
          VALUES (?, ?, ?, ?)
        `)
        .run(dcId, name, code, parsedFloor.value);

      const created = db
        .prepare(`
          SELECT h.*, d.name AS datacenter_name, d.code AS datacenter_code
          FROM halls h
          INNER JOIN datacenters d ON d.id = h.datacenter_id
          WHERE h.id = ?
        `)
        .get(Number(result.lastInsertRowid));

      recordAuditLog(db, {
        actor: req.user,
        action: AUDIT_ACTIONS.CREATE,
        entityType: AUDIT_ENTITIES.HALL,
        entityId: created.id,
        entityLabel: created.code,
        summary: `Zaal ${created.name} (${created.code}) aangemaakt in ${created.datacenter_code}.`,
      });
      return res.status(201).json({ hall: created });
    } catch (err) {
      return handleSqliteError(err, res, next);
    }
  }
);

hallsRouter.put(
  '/:id',
  authenticateToken,
  authorizeRoles(ROLES.SUPERADMIN),
  (req, res, next) => {
    try {
      const id = parsePositiveInt(req.params.id);
      if (!id) {
        return res.status(400).json({ error: 'Ongeldig zaal-ID.' });
      }

      const db = getDb();
      const existing = db.prepare('SELECT * FROM halls WHERE id = ?').get(id);
      if (!existing) {
        return res.status(404).json({ error: 'Zaal niet gevonden.' });
      }

      const dcId =
        req.body?.datacenter_id !== undefined
          ? parsePositiveInt(req.body.datacenter_id)
          : existing.datacenter_id;
      const name =
        req.body?.name !== undefined ? parseRequiredString(req.body.name) : existing.name;
      const code =
        req.body?.code !== undefined
          ? (parseRequiredString(req.body.code)?.toUpperCase() ?? null)
          : existing.code;
      let floor = existing.floor;
      if (req.body?.floor !== undefined) {
        const parsedFloor = parseOptionalString(req.body.floor);
        if (!parsedFloor.valid) {
          return res.status(400).json({ error: 'Veld Verdieping moet een geldige tekst zijn.' });
        }
        floor = parsedFloor.value;
      }

      if (!dcId || !name || !code) {
        return res.status(400).json({
          error: 'Velden Datacenter, Zaalcode en Naam moeten geldig zijn.',
        });
      }

      const dc = db.prepare('SELECT id FROM datacenters WHERE id = ?').get(dcId);
      if (!dc) {
        return res.status(404).json({ error: 'Opgegeven datacenter niet gevonden.' });
      }

      db.prepare(`
        UPDATE halls
        SET datacenter_id = ?, name = ?, code = ?, floor = ?, updated_at = datetime('now')
        WHERE id = ?
      `).run(dcId, name, code, floor, id);

      const updated = db
        .prepare(`
          SELECT h.*, d.name AS datacenter_name, d.code AS datacenter_code
          FROM halls h
          INNER JOIN datacenters d ON d.id = h.datacenter_id
          WHERE h.id = ?
        `)
        .get(id);

      recordAuditLog(db, {
        actor: req.user,
        action: AUDIT_ACTIONS.UPDATE,
        entityType: AUDIT_ENTITIES.HALL,
        entityId: updated.id,
        entityLabel: updated.code,
        summary: `Zaal ${updated.name} (${updated.code}) bijgewerkt.`,
      });
      return res.json({ hall: updated });
    } catch (err) {
      return handleSqliteError(err, res, next);
    }
  }
);

hallsRouter.delete(
  '/:id',
  authenticateToken,
  authorizeRoles(ROLES.SUPERADMIN),
  (req, res, next) => {
    try {
      const id = parsePositiveInt(req.params.id);
      if (!id) {
        return res.status(400).json({ error: 'Ongeldig zaal-ID.' });
      }

      const db = getDb();
      const existing = db.prepare('SELECT id, code, name FROM halls WHERE id = ?').get(id);
      if (!existing) {
        return res.status(404).json({ error: 'Zaal niet gevonden.' });
      }
      db.prepare('DELETE FROM halls WHERE id = ?').run(id);
      recordAuditLog(db, {
        actor: req.user,
        action: AUDIT_ACTIONS.DELETE,
        entityType: AUDIT_ENTITIES.HALL,
        entityId: existing.id,
        entityLabel: existing.code,
        summary: `Zaal ${existing.name} (${existing.code}) verwijderd.`,
      });

      return res.json({ message: 'Zaal verwijderd.' });
    } catch (err) {
      return handleSqliteError(err, res, next);
    }
  }
);

// ============================================================================
// SERVER ROOMS / SERVERRUIMTES (/api/server-rooms)
// ============================================================================

// Basis-query voor serverruimtes: voegt datacenter-, zaal- en bedrijfsinfo toe
// én telt zowel alle gekoppelde badges als het aantal daadwerkelijk actieve badges op dit moment
const SERVER_ROOM_SELECT = `
  SELECT sr.*,
         h.name AS hall_name, h.code AS hall_code, h.floor AS hall_floor,
         d.id AS datacenter_id, d.name AS datacenter_name, d.code AS datacenter_code, d.city AS datacenter_city,
         c.name AS company_name,
         (SELECT COUNT(*) FROM badge_server_rooms bsr WHERE bsr.server_room_id = sr.id) AS assigned_badge_count,
         (SELECT COUNT(*)
          FROM badge_server_rooms bsr
          INNER JOIN badges b ON b.id = bsr.badge_id
          INNER JOIN users u ON u.id = b.user_id
          WHERE bsr.server_room_id = sr.id
            AND u.is_active = 1
            AND b.status = 'ACTIVE'
            AND (b.valid_from IS NULL OR datetime(b.valid_from) <= datetime('now'))
            AND (b.badge_type = 'PERMANENT' OR datetime(b.valid_until) > datetime('now'))
         ) AS active_badge_count
  FROM server_rooms sr
  INNER JOIN halls h ON h.id = sr.hall_id
  INNER JOIN datacenters d ON d.id = h.datacenter_id
  LEFT JOIN companies c ON c.id = sr.company_id
`;

serverRoomsRouter.get(
  '/',
  authenticateToken,
  authorizeRoles(ROLES.SUPERADMIN, ROLES.NOC_ADMIN, ROLES.CLIENT),
  (req, res, next) => {
    try {
      const db = getDb();
      const conditions = [];
      const params = [];

      // Harde data-isolatie voor CLIENT: ziet uitsluitend serverruimtes van eigen company
      if (req.user.role === ROLES.CLIENT) {
        conditions.push('sr.company_id = ?');
        params.push(req.user.company_id);
      } else if (req.query.company_id !== undefined) {
        if (req.query.company_id === 'null' || req.query.company_id === '') {
          conditions.push('sr.company_id IS NULL');
        } else {
          const companyId = parsePositiveInt(req.query.company_id);
          if (!companyId) {
            return res.status(400).json({ error: 'Ongeldige Company-parameter.' });
          }
          conditions.push('sr.company_id = ?');
          params.push(companyId);
        }
      }

      if (req.query.hall_id !== undefined) {
        const hallId = parsePositiveInt(req.query.hall_id);
        if (!hallId) {
          return res.status(400).json({ error: 'Ongeldige Zaal-parameter.' });
        }
        conditions.push('sr.hall_id = ?');
        params.push(hallId);
      }

      if (req.query.datacenter_id !== undefined) {
        const dcId = parsePositiveInt(req.query.datacenter_id);
        if (!dcId) {
          return res.status(400).json({ error: 'Ongeldige Datacenter-parameter.' });
        }
        conditions.push('h.datacenter_id = ?');
        params.push(dcId);
      }

      const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
      const rows = db
        .prepare(`${SERVER_ROOM_SELECT} ${whereClause} ORDER BY d.code, h.code, sr.code`)
        .all(...params);

      return res.json({ server_rooms: rows });
    } catch (err) {
      return next(err);
    }
  }
);

serverRoomsRouter.get(
  '/:id',
  authenticateToken,
  authorizeRoles(ROLES.SUPERADMIN, ROLES.NOC_ADMIN, ROLES.CLIENT),
  (req, res, next) => {
    try {
      const id = parsePositiveInt(req.params.id);
      if (!id) {
        return res.status(400).json({ error: 'Ongeldig serverruimte-ID.' });
      }

      const db = getDb();
      const room = db.prepare(`${SERVER_ROOM_SELECT} WHERE sr.id = ?`).get(id);
      if (!room) {
        return res.status(404).json({ error: 'Serverruimte niet gevonden.' });
      }

      if (req.user.role === ROLES.CLIENT && room.company_id !== req.user.company_id) {
        return res.status(403).json({
          error: 'Geen toegang tot serverruimtes van een ander bedrijf.',
        });
      }

      return res.json({ server_room: room });
    } catch (err) {
      return next(err);
    }
  }
);

// GET /api/server-rooms/:id/badges — lijst van alle badgeowners met toegang tot deze specifieke cage
serverRoomsRouter.get(
  '/:id/badges',
  authenticateToken,
  authorizeRoles(ROLES.SUPERADMIN, ROLES.NOC_ADMIN, ROLES.CLIENT),
  (req, res, next) => {
    try {
      const id = parsePositiveInt(req.params.id);
      if (!id) {
        return res.status(400).json({ error: 'Ongeldig serverruimte-ID.' });
      }

      const db = getDb();
      const room = db.prepare(`${SERVER_ROOM_SELECT} WHERE sr.id = ?`).get(id);
      if (!room) {
        return res.status(404).json({ error: 'Serverruimte niet gevonden.' });
      }

      if (req.user.role === ROLES.CLIENT && room.company_id !== req.user.company_id) {
        return res.status(403).json({
          error: 'Geen toegang tot serverruimtes van een ander bedrijf.',
        });
      }

      const rows = db
        .prepare(`
          SELECT b.id AS badge_id, b.badge_code, b.badge_type, b.status,
                 b.valid_from, b.valid_until,
                 bsr.granted_at,
                 u.id AS user_id, u.first_name, u.last_name, u.email, u.phone, u.is_active,
                 c.name AS company_name
          FROM badge_server_rooms bsr
          INNER JOIN badges b ON b.id = bsr.badge_id
          INNER JOIN users u ON u.id = b.user_id
          LEFT JOIN companies c ON c.id = u.company_id
          WHERE bsr.server_room_id = ?
          ORDER BY u.last_name, u.first_name
        `)
        .all(id);

      const now = new Date();
      const badges = rows.map((row) => ({
        badge_id: row.badge_id,
        user_id: row.user_id,
        badge_code: row.badge_code,
        badge_type: row.badge_type,
        status: row.status,
        ...computeEffectiveBadgeStatus(row, now),
        valid_from: row.valid_from,
        valid_until: row.valid_until,
        granted_at: row.granted_at,
        first_name: row.first_name,
        last_name: row.last_name,
        email: row.email,
        phone: row.phone,
        is_active: row.is_active === 1,
        company_name: row.company_name,
      }));

      return res.json({ server_room: room, badges });
    } catch (err) {
      return next(err);
    }
  }
);

serverRoomsRouter.post(
  '/',
  authenticateToken,
  authorizeRoles(ROLES.SUPERADMIN),
  (req, res, next) => {
    try {
      const { hall_id, company_id, description } = req.body ?? {};
      const hallId = parsePositiveInt(hall_id);
      const name = parseRequiredString(req.body?.name);
      const code = parseRequiredString(req.body?.code)?.toUpperCase() ?? null;
      const parsedDescription = parseOptionalString(description);

      if (!hallId || !name || !code) {
        return res.status(400).json({
          error: 'Velden Zaal, Code en Naam zijn verplicht.',
        });
      }
      if (!parsedDescription.valid) {
        return res.status(400).json({ error: 'Veld Omschrijving moet een geldige tekst zijn.' });
      }

      const db = getDb();
      const hall = db.prepare('SELECT id FROM halls WHERE id = ?').get(hallId);
      if (!hall) {
        return res.status(404).json({ error: 'Opgegeven zaal niet gevonden.' });
      }

      let resolvedCompanyId = null;
      if (company_id !== undefined && company_id !== null && company_id !== '') {
        resolvedCompanyId = parsePositiveInt(company_id);
        if (!resolvedCompanyId) {
          return res.status(400).json({ error: 'Ongeldige Toegewezen Company.' });
        }
        const company = db
          .prepare('SELECT id FROM companies WHERE id = ?')
          .get(resolvedCompanyId);
        if (!company) {
          return res.status(404).json({ error: 'Opgegeven company niet gevonden.' });
        }
      }

      const result = db
        .prepare(`
          INSERT INTO server_rooms (hall_id, company_id, name, code, description)
          VALUES (?, ?, ?, ?, ?)
        `)
        .run(hallId, resolvedCompanyId, name, code, parsedDescription.value);

      const created = db
        .prepare(`${SERVER_ROOM_SELECT} WHERE sr.id = ?`)
        .get(Number(result.lastInsertRowid));

      recordAuditLog(db, {
        actor: req.user,
        action: AUDIT_ACTIONS.CREATE,
        entityType: AUDIT_ENTITIES.SERVER_ROOM,
        entityId: created.id,
        entityLabel: created.code,
        summary: created.company_name
          ? `Serverruimte ${created.name} (${created.code}) aangemaakt en toegewezen aan ${created.company_name}.`
          : `Vrije serverruimte ${created.name} (${created.code}) aangemaakt.`,
        metadata: { company_id: created.company_id, company_name: created.company_name },
      });
      return res.status(201).json({ server_room: created });
    } catch (err) {
      return handleSqliteError(err, res, next);
    }
  }
);

serverRoomsRouter.put(
  '/:id',
  authenticateToken,
  authorizeRoles(ROLES.SUPERADMIN),
  (req, res, next) => {
    try {
      const id = parsePositiveInt(req.params.id);
      if (!id) {
        return res.status(400).json({ error: 'Ongeldig serverruimte-ID.' });
      }

      const db = getDb();
      const existing = db.prepare('SELECT * FROM server_rooms WHERE id = ?').get(id);
      if (!existing) {
        return res.status(404).json({ error: 'Serverruimte niet gevonden.' });
      }

      const hallId =
        req.body?.hall_id !== undefined ? parsePositiveInt(req.body.hall_id) : existing.hall_id;
      const name =
        req.body?.name !== undefined ? parseRequiredString(req.body.name) : existing.name;
      const code =
        req.body?.code !== undefined
          ? (parseRequiredString(req.body.code)?.toUpperCase() ?? null)
          : existing.code;
      let description = existing.description;
      if (req.body?.description !== undefined) {
        const parsedDescription = parseOptionalString(req.body.description);
        if (!parsedDescription.valid) {
          return res.status(400).json({ error: 'Veld Omschrijving moet een geldige tekst zijn.' });
        }
        description = parsedDescription.value;
      }

      let companyId = existing.company_id;
      if (req.body?.company_id !== undefined) {
        if (req.body.company_id === null || req.body.company_id === '') {
          companyId = null;
        } else {
          companyId = parsePositiveInt(req.body.company_id);
          if (!companyId) {
            return res.status(400).json({ error: 'Ongeldige Toegewezen Company.' });
          }
          const company = db.prepare('SELECT id FROM companies WHERE id = ?').get(companyId);
          if (!company) {
            return res.status(404).json({ error: 'Opgegeven company niet gevonden.' });
          }
        }
      }

      if (!hallId || !name || !code) {
        return res.status(400).json({
          error: 'Velden Zaal, Code en Naam moeten geldig zijn.',
        });
      }

      const hall = db.prepare('SELECT id FROM halls WHERE id = ?').get(hallId);
      if (!hall) {
        return res.status(404).json({ error: 'Opgegeven zaal niet gevonden.' });
      }

      // Gebruik een transactie zodat ruimte-update en eventueel opschonen van oude badgerechten
      // samen slagen of samen worden teruggedraaid (atomair)
      db.exec('BEGIN');
      try {
        db.prepare(`
          UPDATE server_rooms
          SET hall_id = ?, company_id = ?, name = ?, code = ?, description = ?, updated_at = datetime('now')
          WHERE id = ?
        `).run(hallId, companyId, name, code, description, id);

        // Als de company van een serverruimte wijzigt, verwijder oude badgetoewijzingen van een ander bedrijf
        if (companyId !== existing.company_id) {
          if (companyId === null) {
            db.prepare('DELETE FROM badge_server_rooms WHERE server_room_id = ?').run(id);
          } else {
            db.prepare(`
              DELETE FROM badge_server_rooms
              WHERE server_room_id = ?
                AND badge_id IN (
                  SELECT b.id FROM badges b
                  INNER JOIN users u ON u.id = b.user_id
                  WHERE u.company_id != ?
                )
            `).run(id, companyId);
          }
        }
        db.exec('COMMIT');
      } catch (txErr) {
        db.exec('ROLLBACK');
        throw txErr;
      }

      const updated = db.prepare(`${SERVER_ROOM_SELECT} WHERE sr.id = ?`).get(id);
      recordAuditLog(db, {
        actor: req.user,
        action: AUDIT_ACTIONS.UPDATE,
        entityType: AUDIT_ENTITIES.SERVER_ROOM,
        entityId: updated.id,
        entityLabel: updated.code,
        summary:
          companyId !== existing.company_id
            ? updated.company_name
              ? `Serverruimte ${updated.code} bijgewerkt en toegewezen aan ${updated.company_name}.`
              : `Serverruimte ${updated.code} vrijgegeven (geen toegewezen bedrijf).`
            : `Serverruimte ${updated.name} (${updated.code}) bijgewerkt.`,
        metadata: {
          previous_company_id: existing.company_id,
          new_company_id: updated.company_id,
        },
      });
      return res.json({ server_room: updated });
    } catch (err) {
      return handleSqliteError(err, res, next);
    }
  }
);

serverRoomsRouter.delete(
  '/:id',
  authenticateToken,
  authorizeRoles(ROLES.SUPERADMIN),
  (req, res, next) => {
    try {
      const id = parsePositiveInt(req.params.id);
      if (!id) {
        return res.status(400).json({ error: 'Ongeldig serverruimte-ID.' });
      }

      const db = getDb();
      const existing = db.prepare('SELECT id, code, name FROM server_rooms WHERE id = ?').get(id);
      if (!existing) {
        return res.status(404).json({ error: 'Serverruimte niet gevonden.' });
      }
      db.prepare('DELETE FROM server_rooms WHERE id = ?').run(id);
      recordAuditLog(db, {
        actor: req.user,
        action: AUDIT_ACTIONS.DELETE,
        entityType: AUDIT_ENTITIES.SERVER_ROOM,
        entityId: existing.id,
        entityLabel: existing.code,
        summary: `Serverruimte ${existing.name} (${existing.code}) verwijderd.`,
      });

      return res.json({ message: 'Serverruimte verwijderd.' });
    } catch (err) {
      return handleSqliteError(err, res, next);
    }
  }
);
