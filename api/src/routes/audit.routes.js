/**
 * Admin Audit Trail-routes (`/api/audit-logs`).
 *
 * Biedt uitsluitend lees- en exportendpoints (append-only) voor `SUPERADMIN` en `SECURITY`:
 * - `GET /api/audit-logs`        : doorzoekbaar en gepagineerd overzicht van alle beheermutaties
 * - `GET /api/audit-logs/export` : Excel-veilige UTF-8 CSV-export met CWE-1236 formula-bescherming
 */
import express from 'express';
import { getDb } from '../db/database.js';
import { authenticateToken, authorizeRoles, ROLES } from '../middleware/auth.js';
import { parsePositiveInt, isValidIsoDate } from '../utils/badge.helpers.js';
import {
  AUDIT_ACTIONS,
  AUDIT_ENTITIES,
  normalizeTimestampToIso,
  escapeCsvCell,
} from '../utils/audit.helpers.js';

const router = express.Router();

const VALID_ACTIONS = new Set(Object.values(AUDIT_ACTIONS));
const VALID_ENTITIES = new Set(Object.values(AUDIT_ENTITIES));
const VALID_ACTOR_ROLES = new Set([...Object.values(ROLES), 'SYSTEM']);

/** Parst een geheel getal >= 0 (gebruikt voor paginatie-`offset`), of `null` bij ongeldige invoer. */
function parseNonNegativeInt(value) {
  const num = Number(value);
  return Number.isInteger(num) && num >= 0 ? num : null;
}

/**
 * Bouwt een geparametriseerde WHERE-clause voor zowel `GET /api/audit-logs` als `/export`.
 */
function parseAuditFilters(query) {
  const conditions = [];
  const params = [];

  if (typeof query.action === 'string' && query.action.trim() !== '') {
    const normalizedAction = query.action.trim().toUpperCase();
    if (!VALID_ACTIONS.has(normalizedAction)) {
      return {
        error: `Ongeldige Actie-filter. Kies uit: ${Array.from(VALID_ACTIONS).join(', ')}.`,
      };
    }
    conditions.push('al.action = ?');
    params.push(normalizedAction);
  }

  if (typeof query.entity_type === 'string' && query.entity_type.trim() !== '') {
    const normalizedEntity = query.entity_type.trim().toUpperCase();
    if (!VALID_ENTITIES.has(normalizedEntity)) {
      return {
        error: `Ongeldige Objecttype-filter. Kies uit: ${Array.from(VALID_ENTITIES).join(', ')}.`,
      };
    }
    conditions.push('al.entity_type = ?');
    params.push(normalizedEntity);
  }

  if (typeof query.actor_role === 'string' && query.actor_role.trim() !== '') {
    const normalizedRole = query.actor_role.trim().toUpperCase();
    if (!VALID_ACTOR_ROLES.has(normalizedRole)) {
      return { error: 'Ongeldige Rol uitvoerder-filter.' };
    }
    conditions.push('al.actor_role = ?');
    params.push(normalizedRole);
  }

  if (typeof query.search === 'string' && query.search.trim() !== '') {
    const term = `%${query.search.trim().toLowerCase()}%`;
    conditions.push(`(
      LOWER(al.actor_email) LIKE ?
      OR LOWER(al.summary) LIKE ?
      OR LOWER(COALESCE(al.entity_label, '')) LIKE ?
      OR LOWER(COALESCE(u.first_name || ' ' || u.last_name, '')) LIKE ?
    )`);
    params.push(term, term, term, term);
  }

  if (query.from !== undefined && query.from !== '') {
    if (!isValidIsoDate(query.from)) {
      return { error: 'Ongeldige datum voor Vanaf datum.' };
    }
    const fromIso = new Date(Date.parse(query.from)).toISOString();
    conditions.push('datetime(al.created_at) >= datetime(?)');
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
    conditions.push('datetime(al.created_at) <= datetime(?)');
    params.push(toDate.toISOString());
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  return { whereClause, params };
}

const AUDIT_FROM_JOIN = `
  FROM audit_logs al
  LEFT JOIN users u ON u.id = al.actor_id
`;

const AUDIT_SELECT = `
  SELECT al.id, al.actor_id, al.actor_email, al.actor_role,
         al.action, al.entity_type, al.entity_id, al.entity_label,
         al.summary, al.metadata_json, al.created_at,
         u.first_name AS actor_first_name, u.last_name AS actor_last_name
`;

/**
 * Vormt een database-rij uit `audit_logs` om naar het JSON-formaat van de API:
 * parst `metadata_json` defensief terug naar een object en normaliseert `created_at` naar ISO UTC.
 */
function formatAuditRow(row) {
  let metadata = null;
  if (row.metadata_json) {
    try {
      metadata = JSON.parse(row.metadata_json);
    } catch {
      metadata = null;
    }
  }

  return {
    id: row.id,
    actor_id: row.actor_id,
    actor_email: row.actor_email,
    actor_role: row.actor_role,
    actor_name:
      row.actor_first_name || row.actor_last_name
        ? `${row.actor_first_name ?? ''} ${row.actor_last_name ?? ''}`.trim()
        : null,
    action: row.action,
    entity_type: row.entity_type,
    entity_id: row.entity_id,
    entity_label: row.entity_label,
    summary: row.summary,
    metadata,
    created_at: normalizeTimestampToIso(row.created_at),
  };
}

// GET /api/audit-logs — gepagineerd overzicht (max. 200 per pagina) met server-side filters
router.get(
  '/',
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

      const filterResult = parseAuditFilters(req.query);
      if (filterResult.error) {
        return res.status(400).json({ error: filterResult.error });
      }

      const { whereClause, params } = filterResult;
      const db = getDb();

      const countRow = db
        .prepare(`SELECT COUNT(*) AS total ${AUDIT_FROM_JOIN} ${whereClause}`)
        .get(...params);
      const total = Number(countRow?.total ?? 0);

      const rows = db
        .prepare(`
          ${AUDIT_SELECT}
          ${AUDIT_FROM_JOIN}
          ${whereClause}
          ORDER BY datetime(al.created_at) DESC, al.id DESC
          LIMIT ? OFFSET ?
        `)
        .all(...params, limit, offset);

      return res.json({
        logs: rows.map(formatAuditRow),
        total,
        limit,
        offset,
      });
    } catch (err) {
      return next(err);
    }
  }
);

// GET /api/audit-logs/export — compliance CSV-export (max. 5000 rijen, zelfde filters als GET /)
router.get(
  '/export',
  authenticateToken,
  authorizeRoles(ROLES.SUPERADMIN, ROLES.SECURITY),
  (req, res, next) => {
    try {
      const filterResult = parseAuditFilters(req.query);
      if (filterResult.error) {
        return res.status(400).json({ error: filterResult.error });
      }

      const { whereClause, params } = filterResult;
      const db = getDb();

      const rows = db
        .prepare(`
          ${AUDIT_SELECT}
          ${AUDIT_FROM_JOIN}
          ${whereClause}
          ORDER BY datetime(al.created_at) DESC, al.id DESC
          LIMIT 5000
        `)
        .all(...params);

      const headers = [
        'Audit ID',
        'Tijdstip (UTC)',
        'Uitgevoerd door',
        'E-mail',
        'Rol',
        'Actie',
        'Objecttype',
        'Object-ID',
        'Objectlabel',
        'Omschrijving',
      ];

      const lines = [headers.map(escapeCsvCell).join(',')];

      for (const row of rows) {
        const actorName =
          row.actor_first_name || row.actor_last_name
            ? `${row.actor_first_name ?? ''} ${row.actor_last_name ?? ''}`.trim()
            : row.actor_email;
        lines.push(
          [
            row.id,
            normalizeTimestampToIso(row.created_at),
            actorName,
            row.actor_email,
            row.actor_role,
            row.action,
            row.entity_type,
            row.entity_id ?? '',
            row.entity_label ?? '',
            row.summary,
          ]
            .map(escapeCsvCell)
            .join(',')
        );
      }

      // UTF-8 BOM (`\uFEFF`) zodat Microsoft Excel accenten en kolommen direct correct opent
      const dateStamp = new Date().toISOString().slice(0, 10);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="audit-trail-${dateStamp}.csv"`
      );
      return res.send(`\uFEFF${lines.join('\r\n')}`);
    } catch (err) {
      return next(err);
    }
  }
);

export default router;
