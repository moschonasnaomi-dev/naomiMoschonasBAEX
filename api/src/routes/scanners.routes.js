/**
 * Entry Point Scanner, toegangslogs, CSV compliance-export en dashboard-analytics (`/api/scanners`).
 *
 * Endpoints:
 * - `POST /api/scanners/verify`      : kernbeslissing voor fysieke toegang (API-key OF SUPERADMIN JWT).
 *   Voert 7 opeenvolgende controles uit en logt ELKE poging in `access_logs`.
 * - `GET  /api/scanners/logs`        : doorzoekbare en gepagineerde auditlogs (SUPERADMIN & SECURITY).
 * - `GET  /api/scanners/logs/export` : Excel-veilige UTF-8 CSV-export met formula-injection bescherming.
 * - `GET  /api/scanners/analytics`   : geaggregeerde KPI's, 7-daagse trend, security alerts (>= 3
 *   weigeringen in 24u), verloop-radar (< 7 dagen) en bezettingsgraad per datacenter.
 */
import express from 'express';
import { getDb } from '../db/database.js';
import {
  authenticateToken,
  authorizeRoles,
  authenticateScannerOrRoles,
  ROLES,
} from '../middleware/auth.js';
import {
  parsePositiveInt,
  isValidIsoDate,
  computeEffectiveBadgeStatus,
} from '../utils/badge.helpers.js';

const router = express.Router();

/**
 * Normaliseert SQLite timestamps (`YYYY-MM-DD HH:MM:SS`) naar volledige UTC ISO-8601 strings
 * zodat de Angular-frontend datums altijd correct in de lokale tijdzone van de browser toont.
 */
function normalizeTimestampToIso(value) {
  if (!value || typeof value !== 'string') return value;
  // SQLite datetime('now') retourneert 'YYYY-MM-DD HH:MM:SS' in UTC zonder 'T'/'Z'
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(value)) {
    return `${value.replace(' ', 'T')}.000Z`;
  }
  return value;
}

/**
 * Escapet een celwaarde voor RFC-4180 CSV én beschermt tegen CSV Formula Injection (CWE-1236)
 * door waarden die beginnen met `=`, `+`, `-`, `@`, tab of CR te prefixen met een apostrof.
 */
function escapeCsvCell(value) {
  const raw = value === null || value === undefined ? '' : String(value);
  // Voorkom CSV formula-injection in Excel (=, +, -, @, tab, CR)
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

function parseNonNegativeInt(value) {
  const num = Number(value);
  return Number.isInteger(num) && num >= 0 ? num : null;
}

/**
 * Bouwt een dynamische, geparametriseerde SQL WHERE-clause op basis van optionele queryfilters
 * (`granted`, `server_room_id`, `badge_code`, `search`, `from`, `to`).
 * Gedeeld door zowel `GET /logs` als `GET /logs/export` zodat de export exact overeenkomt met de filterweergave.
 */
function parseLogFilters(query) {
  const conditions = [];
  const params = [];

  if (query.granted !== undefined && query.granted !== '') {
    const raw = String(query.granted).trim().toLowerCase();
    if (raw === 'true' || raw === '1') {
      conditions.push('al.granted = 1');
    } else if (raw === 'false' || raw === '0') {
      conditions.push('al.granted = 0');
    } else {
      return { error: 'Ongeldige Resultaat-filter. Gebruik true of false.' };
    }
  }

  if (query.server_room_id !== undefined && query.server_room_id !== '') {
    const roomId = parsePositiveInt(query.server_room_id);
    if (!roomId) {
      return { error: 'Ongeldige Serverruimte-parameter.' };
    }
    conditions.push('al.server_room_id = ?');
    params.push(roomId);
  }

  if (typeof query.badge_code === 'string' && query.badge_code.trim() !== '') {
    conditions.push('UPPER(al.badge_code) LIKE ?');
    params.push(`%${query.badge_code.trim().toUpperCase()}%`);
  }

  if (typeof query.search === 'string' && query.search.trim() !== '') {
    const term = `%${query.search.trim().toLowerCase()}%`;
    conditions.push(`(
      LOWER(al.badge_code) LIKE ?
      OR LOWER(al.reason) LIKE ?
      OR LOWER(COALESCE(sr.code, '')) LIKE ?
      OR LOWER(COALESCE(sr.name, '')) LIKE ?
      OR LOWER(COALESCE(u.first_name || ' ' || u.last_name, '')) LIKE ?
      OR LOWER(COALESCE(c.name, '')) LIKE ?
    )`);
    params.push(term, term, term, term, term, term);
  }

  if (query.from !== undefined && query.from !== '') {
    if (!isValidIsoDate(query.from)) {
      return { error: 'Ongeldige datum voor Vanaf datum.' };
    }
    const fromIso = new Date(Date.parse(query.from)).toISOString();
    conditions.push('datetime(al.scanned_at) >= datetime(?)');
    params.push(fromIso);
  }

  if (query.to !== undefined && query.to !== '') {
    if (!isValidIsoDate(query.to)) {
      return { error: 'Ongeldige datum voor Tot en met datum.' };
    }
    const rawTo = String(query.to).trim();
    const toDate = /^\d{4}-\d{2}-\d{2}$/.test(rawTo)
      ? new Date(`${rawTo}T23:59:59.999Z`)
      : new Date(Date.parse(rawTo));
    conditions.push('datetime(al.scanned_at) <= datetime(?)');
    params.push(toDate.toISOString());
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  return { whereClause, params };
}

const LOGS_FROM_JOIN = `
  FROM access_logs al
  LEFT JOIN server_rooms sr ON sr.id = al.server_room_id
  LEFT JOIN halls h ON h.id = sr.hall_id
  LEFT JOIN datacenters d ON d.id = h.datacenter_id
  LEFT JOIN badges b ON b.id = al.badge_id
  LEFT JOIN users u ON u.id = b.user_id
  LEFT JOIN companies c ON c.id = u.company_id
`;

const LOGS_SELECT_COLUMNS = `
  SELECT al.id, al.badge_code, al.badge_id, al.server_room_id,
         al.granted, al.reason, al.scanned_at,
         sr.code AS server_room_code, sr.name AS server_room_name,
         h.code AS hall_code, h.name AS hall_name,
         d.code AS datacenter_code, d.name AS datacenter_name,
         u.first_name AS owner_first_name, u.last_name AS owner_last_name,
         c.name AS company_name
`;

function logAccessAttempt(db, { badgeCode, badgeId = null, serverRoomId = null, granted, reason }) {
  db.prepare(`
    INSERT INTO access_logs (badge_code, badge_id, server_room_id, granted, reason, scanned_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(badgeCode, badgeId, serverRoomId, granted ? 1 : 0, reason, new Date().toISOString());
}

// POST /api/scanners/verify
// Entry point scanner verificatie op basis van badge_code en server_room_id of server_room_code.
// Beveiligd met x-scanner-api-key header OF JWT van SUPERADMIN.
router.post(
  '/verify',
  authenticateScannerOrRoles(ROLES.SUPERADMIN),
  (req, res, next) => {
    try {
      const { badge_code, server_room_id, server_room_code } = req.body ?? {};
      const normalizedBadgeCode =
        typeof badge_code === 'string' ? badge_code.trim().toUpperCase() : '';

      if (!normalizedBadgeCode) {
        return res.status(400).json({ error: 'Badge-code is verplicht.' });
      }

      const hasRoomId =
        server_room_id !== undefined && server_room_id !== null && server_room_id !== '';
      const hasRoomCode = typeof server_room_code === 'string' && server_room_code.trim() !== '';

      if (!hasRoomId && !hasRoomCode) {
        return res.status(400).json({
          error: 'Geef een Serverruimte of Serverruimte-code op.',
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
          return res.status(400).json({ error: 'Ongeldige Serverruimte.' });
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

      // Controleketen (fail-closed): toegang wordt alleen verleend als ALLE 6 voorwaarden slagen.
      // Elke weigering logt direct in `access_logs` met een specifieke reden en code.

      // 1. Account van de badgeowner moet actief zijn
      if (badgeRow.user_is_active !== 1) {
        return deny('USER_INACTIVE', 'Account van badgeowner is gedeactiveerd.');
      }

      // 2. Badge zelf moet status ACTIVE hebben (niet INACTIVE of REVOKED)
      if (badgeRow.status !== 'ACTIVE') {
        return deny('BADGE_INACTIVE', `Badge is niet actief (${badgeRow.status}).`);
      }

      // 3. Startdatum (valid_from) moet al bereikt zijn
      if (effective.is_not_yet_valid) {
        return deny('BADGE_NOT_YET_VALID', 'Badge is nog niet geldig.');
      }

      // 4. Tijdelijke badge mag niet verlopen zijn (valid_until > nu)
      if (effective.is_expired) {
        return deny('BADGE_EXPIRED', 'Tijdelijke badge is verlopen.');
      }

      // 5. Harde tenant-controle: serverruimte moet toegewezen zijn aan hetzelfde bedrijf als de badgeowner
      if (room.company_id === null || room.company_id !== badgeRow.user_company_id) {
        return deny(
          'COMPANY_MISMATCH',
          'Serverruimte behoort niet tot het bedrijf van deze badgeowner.'
        );
      }

      // 6. Specifieke ruimte-machtiging in de veel-op-veel tabel `badge_server_rooms`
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

      // Alle controles geslaagd -> toegang verlenen en vastleggen in het auditlogboek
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
// Recente toegangslogs met filters en paginatie voor SUPERADMIN en SECURITY (read-only)
router.get(
  '/logs',
  authenticateToken,
  authorizeRoles(ROLES.SUPERADMIN, ROLES.SECURITY),
  (req, res, next) => {
    try {
      const requestedLimit =
        req.query.limit !== undefined && req.query.limit !== ''
          ? parsePositiveInt(req.query.limit)
          : 50;
      if (!requestedLimit) {
        return res.status(400).json({ error: 'Ongeldige limit parameter.' });
      }
      const limit = Math.min(requestedLimit, 200);

      const offset =
        req.query.offset !== undefined && req.query.offset !== ''
          ? parseNonNegativeInt(req.query.offset)
          : 0;
      if (offset === null) {
        return res.status(400).json({ error: 'Ongeldige offset parameter.' });
      }

      const filterResult = parseLogFilters(req.query);
      if (filterResult.error) {
        return res.status(400).json({ error: filterResult.error });
      }

      const { whereClause, params } = filterResult;
      const db = getDb();

      const countRow = db
        .prepare(`SELECT COUNT(*) AS total ${LOGS_FROM_JOIN} ${whereClause}`)
        .get(...params);
      const total = Number(countRow?.total ?? 0);

      const rows = db
        .prepare(`
          ${LOGS_SELECT_COLUMNS}
          ${LOGS_FROM_JOIN}
          ${whereClause}
          ORDER BY datetime(al.scanned_at) DESC, al.id DESC
          LIMIT ? OFFSET ?
        `)
        .all(...params, limit, offset);

      const logs = rows.map((row) => ({
        ...row,
        granted: row.granted === 1,
        scanned_at: normalizeTimestampToIso(row.scanned_at),
      }));

      return res.json({ logs, total, limit, offset });
    } catch (err) {
      return next(err);
    }
  }
);

// GET /api/scanners/logs/export
// Compliance CSV-export van gefilterde toegangslogs voor SUPERADMIN en SECURITY
router.get(
  '/logs/export',
  authenticateToken,
  authorizeRoles(ROLES.SUPERADMIN, ROLES.SECURITY),
  (req, res, next) => {
    try {
      const filterResult = parseLogFilters(req.query);
      if (filterResult.error) {
        return res.status(400).json({ error: filterResult.error });
      }

      const { whereClause, params } = filterResult;
      const db = getDb();

      const rows = db
        .prepare(`
          ${LOGS_SELECT_COLUMNS}
          ${LOGS_FROM_JOIN}
          ${whereClause}
          ORDER BY datetime(al.scanned_at) DESC, al.id DESC
          LIMIT 5000
        `)
        .all(...params);

      const headers = [
        'Log ID',
        'Tijdstip (UTC)',
        'Badge-code',
        'Badgeowner',
        'Bedrijf',
        'Datacenter',
        'Zaal',
        'Serverruimte-code',
        'Serverruimte',
        'Resultaat',
        'Reden',
      ];

      const lines = [headers.map(escapeCsvCell).join(',')];

      for (const row of rows) {
        const ownerName = row.owner_first_name
          ? `${row.owner_first_name} ${row.owner_last_name}`.trim()
          : 'Onbekend';
        lines.push(
          [
            row.id,
            normalizeTimestampToIso(row.scanned_at),
            row.badge_code,
            ownerName,
            row.company_name ?? '',
            row.datacenter_code ? `${row.datacenter_code} (${row.datacenter_name})` : '',
            row.hall_name ?? '',
            row.server_room_code ?? '',
            row.server_room_name ?? '',
            row.granted === 1 ? 'VERLEEND' : 'GEWEIGERD',
            row.reason,
          ]
            .map(escapeCsvCell)
            .join(',')
        );
      }

      // Voorzie het CSV-bestand van een UTF-8 BOM (`\uFEFF`) zodat Microsoft Excel
      // speciale tekens (zoals ë, é) direct correct herkent bij het openen
      const dateStamp = new Date().toISOString().slice(0, 10);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="toegangslogs-${dateStamp}.csv"`
      );
      return res.send(`\uFEFF${lines.join('\r\n')}`);
    } catch (err) {
      return next(err);
    }
  }
);

// GET /api/scanners/analytics
// Dashboard-analytics, verloop-radar, verdachte activiteit en datacenter-bezetting
router.get(
  '/analytics',
  authenticateToken,
  authorizeRoles(ROLES.SUPERADMIN, ROLES.SECURITY),
  (_req, res, next) => {
    try {
      const db = getDb();
      const now = new Date();
      const nowMs = now.getTime();
      const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;
      const last24hIso = new Date(nowMs - 24 * 60 * 60 * 1000).toISOString();

      // 1. Totaalstatistieken
      const totalsRow = db
        .prepare(`
          SELECT COUNT(*) AS total_scans,
                 SUM(CASE WHEN granted = 1 THEN 1 ELSE 0 END) AS granted_scans,
                 SUM(CASE WHEN granted = 0 THEN 1 ELSE 0 END) AS denied_scans
          FROM access_logs
        `)
        .get();

      const totalScans = Number(totalsRow?.total_scans ?? 0);
      const grantedScans = Number(totalsRow?.granted_scans ?? 0);
      const deniedScans = Number(totalsRow?.denied_scans ?? 0);
      const grantRate = totalScans > 0 ? Math.round((grantedScans / totalScans) * 100) : 0;

      // 2. Activiteit per dag (laatste 7 dagen)
      const sevenDaysAgoDate = new Date(nowMs - 6 * 24 * 60 * 60 * 1000);
      sevenDaysAgoDate.setUTCHours(0, 0, 0, 0);

      const dailyRows = db
        .prepare(`
          SELECT substr(datetime(scanned_at), 1, 10) AS day,
                 SUM(CASE WHEN granted = 1 THEN 1 ELSE 0 END) AS granted,
                 SUM(CASE WHEN granted = 0 THEN 1 ELSE 0 END) AS denied
          FROM access_logs
          WHERE datetime(scanned_at) >= datetime(?)
          GROUP BY day
          ORDER BY day ASC
        `)
        .all(sevenDaysAgoDate.toISOString());

      const dailyMap = new Map(
        dailyRows.map((r) => [
          r.day,
          { granted: Number(r.granted ?? 0), denied: Number(r.denied ?? 0) },
        ])
      );

      const dailyActivity = [];
      for (let offset = 6; offset >= 0; offset -= 1) {
        const d = new Date(nowMs - offset * 24 * 60 * 60 * 1000);
        const key = d.toISOString().slice(0, 10);
        const entry = dailyMap.get(key) ?? { granted: 0, denied: 0 };
        const dayPart = key.slice(8, 10);
        const monthPart = key.slice(5, 7);
        dailyActivity.push({
          date: key,
          label: `${dayPart}-${monthPart}`,
          granted: entry.granted,
          denied: entry.denied,
          total: entry.granted + entry.denied,
        });
      }

      // 3. Top weigeringsredenen
      const topDenialReasons = db
        .prepare(`
          SELECT reason, COUNT(*) AS count
          FROM access_logs
          WHERE granted = 0
          GROUP BY reason
          ORDER BY count DESC, reason ASC
          LIMIT 6
        `)
        .all()
        .map((r) => ({ reason: r.reason, count: Number(r.count) }));

      // 4. Verdachte activiteit: badges met >= 3 geweigerde pogingen in de laatste 24 uur
      const suspiciousRows = db
        .prepare(`
          SELECT al.badge_code,
                 COUNT(*) AS denied_count,
                 MAX(al.id) AS latest_log_id
          FROM access_logs al
          WHERE al.granted = 0
            AND datetime(al.scanned_at) >= datetime(?)
          GROUP BY UPPER(al.badge_code)
          HAVING COUNT(*) >= 3
          ORDER BY denied_count DESC, latest_log_id DESC
        `)
        .all(last24hIso);

      const suspiciousAlerts = suspiciousRows.map((row) => {
        const latestLog = db
          .prepare(`
            SELECT al.scanned_at, al.reason, sr.code AS room_code, sr.name AS room_name
            FROM access_logs al
            LEFT JOIN server_rooms sr ON sr.id = al.server_room_id
            WHERE al.id = ?
          `)
          .get(row.latest_log_id);

        const badgeRow = db
          .prepare(`
            SELECT b.id AS badge_id, b.badge_type, b.status, b.valid_from, b.valid_until,
                   u.id AS user_id, u.first_name, u.last_name, u.is_active,
                   c.name AS company_name
            FROM badges b
            INNER JOIN users u ON u.id = b.user_id
            LEFT JOIN companies c ON c.id = u.company_id
            WHERE UPPER(b.badge_code) = UPPER(?)
          `)
          .get(row.badge_code);

        const effective = badgeRow ? computeEffectiveBadgeStatus(badgeRow, now) : null;

        return {
          badge_code: row.badge_code,
          denied_count: Number(row.denied_count),
          last_attempt_at: normalizeTimestampToIso(latestLog?.scanned_at ?? null),
          last_reason: latestLog?.reason ?? 'Geweigerd',
          last_room_code: latestLog?.room_code ?? null,
          badge_id: badgeRow?.badge_id ?? null,
          badgeowner_id: badgeRow?.user_id ?? null,
          owner_name: badgeRow ? `${badgeRow.first_name} ${badgeRow.last_name}` : null,
          company_name: badgeRow?.company_name ?? null,
          badge_status: badgeRow?.status ?? null,
          effective_status: effective?.effective_status ?? null,
          can_revoke: Boolean(badgeRow && badgeRow.status !== 'REVOKED'),
        };
      });

      // 5. Verloop-radar: tijdelijke actieve badges die binnen 7 dagen verlopen
      const tempBadges = db
        .prepare(`
          SELECT b.id AS badge_id, b.badge_code, b.badge_type, b.status, b.valid_from, b.valid_until,
                 u.id AS badgeowner_id, u.first_name, u.last_name, u.email, u.is_active,
                 c.name AS company_name
          FROM badges b
          INNER JOIN users u ON u.id = b.user_id
          LEFT JOIN companies c ON c.id = u.company_id
          WHERE b.badge_type = 'TEMPORARY'
            AND b.status = 'ACTIVE'
            AND u.is_active = 1
            AND b.valid_until IS NOT NULL
          ORDER BY datetime(b.valid_until) ASC
        `)
        .all();

      const expiringBadges = tempBadges
        .map((b) => {
          const untilMs = Date.parse(b.valid_until);
          if (Number.isNaN(untilMs)) return null;
          const diffMs = untilMs - nowMs;
          if (diffMs <= 0 || diffMs > sevenDaysMs) return null;
          return {
            badgeowner_id: b.badgeowner_id,
            first_name: b.first_name,
            last_name: b.last_name,
            email: b.email,
            company_name: b.company_name,
            badge_id: b.badge_id,
            badge_code: b.badge_code,
            valid_until: b.valid_until,
            hours_remaining: Math.max(1, Math.ceil(diffMs / (60 * 60 * 1000))),
            days_remaining: Math.max(1, Math.ceil(diffMs / (24 * 60 * 60 * 1000))),
          };
        })
        .filter(Boolean);

      // 6. Bezetting per datacenter
      const dcRows = db
        .prepare(`
          SELECT d.id, d.code, d.name, d.city,
                 COUNT(DISTINCT sr.id) AS total_rooms,
                 COUNT(DISTINCT CASE WHEN sr.company_id IS NOT NULL THEN sr.id END) AS assigned_rooms,
                 COUNT(DISTINCT CASE
                   WHEN b.status = 'ACTIVE'
                    AND u.is_active = 1
                    AND (b.badge_type = 'PERMANENT' OR datetime(b.valid_until) > datetime('now'))
                   THEN b.id
                 END) AS active_badges
          FROM datacenters d
          LEFT JOIN halls h ON h.datacenter_id = d.id
          LEFT JOIN server_rooms sr ON sr.hall_id = h.id
          LEFT JOIN badge_server_rooms bsr ON bsr.server_room_id = sr.id
          LEFT JOIN badges b ON b.id = bsr.badge_id
          LEFT JOIN users u ON u.id = b.user_id
          GROUP BY d.id
          ORDER BY d.code
        `)
        .all();

      const datacenterOccupancy = dcRows.map((dc) => {
        const totalRooms = Number(dc.total_rooms ?? 0);
        const assignedRooms = Number(dc.assigned_rooms ?? 0);
        const freeRooms = Math.max(0, totalRooms - assignedRooms);
        return {
          id: dc.id,
          code: dc.code,
          name: dc.name,
          city: dc.city,
          total_rooms: totalRooms,
          assigned_rooms: assignedRooms,
          free_rooms: freeRooms,
          occupancy_rate: totalRooms > 0 ? Math.round((assignedRooms / totalRooms) * 100) : 0,
          active_badges: Number(dc.active_badges ?? 0),
        };
      });

      return res.json({
        generated_at: now.toISOString(),
        totals: {
          total_scans: totalScans,
          granted_scans: grantedScans,
          denied_scans: deniedScans,
          grant_rate: grantRate,
        },
        daily_activity: dailyActivity,
        top_denial_reasons: topDenialReasons,
        suspicious_alerts: suspiciousAlerts,
        expiring_badges: expiringBadges,
        datacenter_occupancy: datacenterOccupancy,
      });
    } catch (err) {
      return next(err);
    }
  }
);

export default router;
