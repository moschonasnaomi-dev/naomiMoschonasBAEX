import express from 'express';
import { getDb } from '../db/database.js';
import {
  authenticateToken,
  authorizeRoles,
  authenticateScannerOrRoles,
  ROLES,
} from '../middleware/auth.js';
import { parsePositiveInt, computeEffectiveBadgeStatus } from '../utils/badge.helpers.js';

const router = express.Router();

function logAccessAttempt(db, { badgeCode, badgeId = null, serverRoomId = null, granted, reason }) {
  db.prepare(`
    INSERT INTO access_logs (badge_code, badge_id, server_room_id, granted, reason)
    VALUES (?, ?, ?, ?, ?)
  `).run(badgeCode, badgeId, serverRoomId, granted ? 1 : 0, reason);
}

// POST /api/scanners/verify
// Entry point scanner verificatie op basis van badge_code en server_room_id of server_room_code.
// Beveiligd met x-scanner-api-key header OF JWT van SUPERADMIN / NOC_ADMIN / SECURITY.
router.post(
  '/verify',
  authenticateScannerOrRoles(ROLES.SUPERADMIN, ROLES.NOC_ADMIN, ROLES.SECURITY),
  (req, res, next) => {
    try {
      const { badge_code, server_room_id, server_room_code } = req.body ?? {};
      const normalizedBadgeCode =
        typeof badge_code === 'string' ? badge_code.trim().toUpperCase() : '';

      if (!normalizedBadgeCode) {
        return res.status(400).json({ error: 'badge_code is verplicht.' });
      }

      const hasRoomId =
        server_room_id !== undefined && server_room_id !== null && server_room_id !== '';
      const hasRoomCode = typeof server_room_code === 'string' && server_room_code.trim() !== '';

      if (!hasRoomId && !hasRoomCode) {
        return res.status(400).json({
          error: 'Geef een server_room_id of server_room_code op.',
        });
      }

      const db = getDb();
      const checkedAt = new Date();

      const roomSelect = `
        SELECT sr.id, sr.code, sr.name, sr.company_id,
               c.name AS company_name,
               h.id AS hall_id, h.code AS hall_code, h.name AS hall_name,
               d.id AS datacenter_id, d.code AS datacenter_code, d.name AS datacenter_name, d.city AS datacenter_city
        FROM server_rooms sr
        INNER JOIN halls h ON h.id = sr.hall_id
        INNER JOIN datacenters d ON d.id = h.datacenter_id
        LEFT JOIN companies c ON c.id = sr.company_id
      `;

      let room = null;
      if (hasRoomId) {
        const parsedRoomId = parsePositiveInt(server_room_id);
        if (!parsedRoomId) {
          return res.status(400).json({ error: 'Ongeldige server_room_id.' });
        }
        room = db.prepare(`${roomSelect} WHERE sr.id = ?`).get(parsedRoomId);
      } else {
        room = db
          .prepare(`${roomSelect} WHERE UPPER(sr.code) = ?`)
          .get(server_room_code.trim().toUpperCase());
      }

      if (!room) {
        const reason = 'Serverruimte niet gevonden.';
        logAccessAttempt(db, {
          badgeCode: normalizedBadgeCode,
          granted: false,
          reason,
        });
        return res.status(404).json({
          granted: false,
          code: 'ROOM_NOT_FOUND',
          reason,
          checked_at: checkedAt.toISOString(),
        });
      }

      const roomSummary = {
        id: room.id,
        code: room.code,
        name: room.name,
        company_id: room.company_id,
        company_name: room.company_name,
        hall_code: room.hall_code,
        hall_name: room.hall_name,
        datacenter_code: room.datacenter_code,
        datacenter_name: room.datacenter_name,
      };

      const badgeRow = db
        .prepare(`
          SELECT b.id, b.user_id, b.badge_code, b.badge_type, b.status, b.valid_from, b.valid_until,
                 u.first_name, u.last_name, u.email, u.company_id AS user_company_id, u.is_active AS user_is_active,
                 c.name AS user_company_name
          FROM badges b
          INNER JOIN users u ON u.id = b.user_id
          LEFT JOIN companies c ON c.id = u.company_id
          WHERE UPPER(b.badge_code) = ?
        `)
        .get(normalizedBadgeCode);

      if (!badgeRow) {
        const reason = 'Onbekende badge-code.';
        logAccessAttempt(db, {
          badgeCode: normalizedBadgeCode,
          serverRoomId: room.id,
          granted: false,
          reason,
        });
        return res.json({
          granted: false,
          code: 'BADGE_NOT_FOUND',
          reason,
          server_room: roomSummary,
          checked_at: checkedAt.toISOString(),
        });
      }

      const effective = computeEffectiveBadgeStatus(badgeRow, checkedAt);

      const badgeSummary = {
        id: badgeRow.id,
        badge_code: badgeRow.badge_code,
        badge_type: badgeRow.badge_type,
        status: badgeRow.status,
        effective_status: effective.effective_status,
        valid_from: badgeRow.valid_from,
        valid_until: badgeRow.valid_until,
      };

      const ownerSummary = {
        id: badgeRow.user_id,
        first_name: badgeRow.first_name,
        last_name: badgeRow.last_name,
        email: badgeRow.email,
        company_id: badgeRow.user_company_id,
        company_name: badgeRow.user_company_name,
        is_active: badgeRow.user_is_active === 1,
      };

      const deny = (code, reason) => {
        logAccessAttempt(db, {
          badgeCode: badgeRow.badge_code,
          badgeId: badgeRow.id,
          serverRoomId: room.id,
          granted: false,
          reason,
        });
        return res.json({
          granted: false,
          code,
          reason,
          badge: badgeSummary,
          badgeowner: ownerSummary,
          server_room: roomSummary,
          checked_at: checkedAt.toISOString(),
        });
      };

      if (badgeRow.user_is_active !== 1) {
        return deny('USER_INACTIVE', 'Account van badgeowner is gedeactiveerd.');
      }

      if (badgeRow.status !== 'ACTIVE') {
        return deny('BADGE_INACTIVE', `Badge is niet actief (${badgeRow.status}).`);
      }

      if (effective.is_not_yet_valid) {
        return deny('BADGE_NOT_YET_VALID', 'Badge is nog niet geldig.');
      }

      if (effective.is_expired) {
        return deny('BADGE_EXPIRED', 'Tijdelijke badge is verlopen.');
      }

      if (room.company_id === null || room.company_id !== badgeRow.user_company_id) {
        return deny(
          'COMPANY_MISMATCH',
          'Serverruimte behoort niet tot het bedrijf van deze badgeowner.'
        );
      }

      const roomPermission = db
        .prepare(`
          SELECT 1 FROM badge_server_rooms
          WHERE badge_id = ? AND server_room_id = ?
        `)
        .get(badgeRow.id, room.id);

      if (!roomPermission) {
        return deny(
          'ROOM_ACCESS_DENIED',
          'Badge heeft geen toegang tot deze specifieke serverruimte.'
        );
      }

      const grantReason = 'Toegang verleend.';
      logAccessAttempt(db, {
        badgeCode: badgeRow.badge_code,
        badgeId: badgeRow.id,
        serverRoomId: room.id,
        granted: true,
        reason: grantReason,
      });

      return res.json({
        granted: true,
        code: 'ACCESS_GRANTED',
        reason: grantReason,
        badge: badgeSummary,
        badgeowner: ownerSummary,
        server_room: roomSummary,
        checked_at: checkedAt.toISOString(),
      });
    } catch (err) {
      return next(err);
    }
  }
);

// GET /api/scanners/logs
// Recente toegangslogs voor SUPERADMIN, NOC_ADMIN en SECURITY (read-only)
router.get(
  '/logs',
  authenticateToken,
  authorizeRoles(ROLES.SUPERADMIN, ROLES.NOC_ADMIN, ROLES.SECURITY),
  (req, res, next) => {
    try {
      const requestedLimit = parsePositiveInt(req.query.limit);
      const limit = requestedLimit ? Math.min(requestedLimit, 200) : 50;

      const db = getDb();
      const rows = db
        .prepare(`
          SELECT al.id, al.badge_code, al.badge_id, al.server_room_id,
                 al.granted, al.reason, al.scanned_at,
                 sr.code AS server_room_code, sr.name AS server_room_name,
                 h.code AS hall_code, h.name AS hall_name,
                 d.code AS datacenter_code, d.name AS datacenter_name,
                 u.first_name AS owner_first_name, u.last_name AS owner_last_name,
                 c.name AS company_name
          FROM access_logs al
          LEFT JOIN server_rooms sr ON sr.id = al.server_room_id
          LEFT JOIN halls h ON h.id = sr.hall_id
          LEFT JOIN datacenters d ON d.id = h.datacenter_id
          LEFT JOIN badges b ON b.id = al.badge_id
          LEFT JOIN users u ON u.id = b.user_id
          LEFT JOIN companies c ON c.id = u.company_id
          ORDER BY al.id DESC
          LIMIT ?
        `)
        .all(limit);

      const logs = rows.map((row) => ({
        ...row,
        granted: row.granted === 1,
      }));

      return res.json({ logs });
    } catch (err) {
      return next(err);
    }
  }
);

export default router;
