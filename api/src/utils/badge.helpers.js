import crypto from 'node:crypto';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function parsePositiveInt(value) {
  const num = Number(value);
  return Number.isInteger(num) && num > 0 ? num : null;
}

export function isValidEmail(value) {
  return typeof value === 'string' && EMAIL_REGEX.test(value.trim());
}

export function parseRequiredString(value) {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

export function parseOptionalString(value) {
  if (value === undefined || value === null || value === '') {
    return { valid: true, value: null };
  }
  if (typeof value !== 'string') {
    return { valid: false, value: null };
  }
  const trimmed = value.trim();
  return { valid: true, value: trimmed || null };
}

export function isValidIsoDate(value) {
  if (typeof value !== 'string' || !value.trim()) {
    return false;
  }
  const timestamp = Date.parse(value);
  return !Number.isNaN(timestamp);
}

export function normalizeIsoDate(value) {
  return new Date(Date.parse(value)).toISOString();
}

export function computeEffectiveBadgeStatus(badge, now = new Date()) {
  const validFromMs = badge.valid_from ? Date.parse(badge.valid_from) : null;
  const validUntilMs = badge.valid_until ? Date.parse(badge.valid_until) : null;
  const nowMs = now.getTime();

  const isNotYetValid = validFromMs !== null && !Number.isNaN(validFromMs) && validFromMs > nowMs;
  const isExpired =
    badge.badge_type === 'TEMPORARY' &&
    validUntilMs !== null &&
    !Number.isNaN(validUntilMs) &&
    validUntilMs <= nowMs;

  let effectiveStatus = badge.status;
  if (badge.status === 'ACTIVE') {
    if (isExpired) {
      effectiveStatus = 'EXPIRED';
    } else if (isNotYetValid) {
      effectiveStatus = 'PENDING';
    }
  }

  return {
    is_expired: isExpired,
    is_not_yet_valid: isNotYetValid,
    effective_status: effectiveStatus,
  };
}

export function generateBadgeCode(companyName = 'DC') {
  const prefix = companyName
    .replace(/[^a-zA-Z0-9]/g, '')
    .toUpperCase()
    .slice(0, 4)
    .padEnd(2, 'X');
  const randomPart = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `BDG-${prefix}-${randomPart}`;
}

export function getBadgeAssignedRooms(db, badgeId) {
  return db
    .prepare(`
      SELECT sr.id, sr.code, sr.name, sr.description, sr.company_id,
             h.id AS hall_id, h.code AS hall_code, h.name AS hall_name, h.floor AS hall_floor,
             d.id AS datacenter_id, d.code AS datacenter_code, d.name AS datacenter_name, d.city AS datacenter_city,
             bsr.granted_at, bsr.granted_by
      FROM badge_server_rooms bsr
      INNER JOIN server_rooms sr ON sr.id = bsr.server_room_id
      INNER JOIN halls h ON h.id = sr.hall_id
      INNER JOIN datacenters d ON d.id = h.datacenter_id
      WHERE bsr.badge_id = ?
      ORDER BY d.code, h.code, sr.code
    `)
    .all(badgeId);
}

export function formatBadgeOwnerRow(db, row) {
  if (!row) return null;

  const badge = row.badge_id
    ? {
        id: row.badge_id,
        badge_code: row.badge_code,
        badge_type: row.badge_type,
        status: row.badge_status,
        valid_from: row.valid_from,
        valid_until: row.valid_until,
        created_by: row.badge_created_by,
        created_at: row.badge_created_at,
        updated_at: row.badge_updated_at,
        ...computeEffectiveBadgeStatus({
          badge_type: row.badge_type,
          status: row.badge_status,
          valid_from: row.valid_from,
          valid_until: row.valid_until,
        }),
      }
    : null;

  const serverRooms = row.badge_id ? getBadgeAssignedRooms(db, row.badge_id) : [];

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
    badge,
    server_rooms: serverRooms,
  };
}

const BADGEOWNER_SELECT = `
  SELECT u.id, u.email, u.role, u.first_name, u.last_name, u.phone,
         u.company_id, u.is_active, u.created_at, u.updated_at,
         c.name AS company_name,
         b.id AS badge_id, b.badge_code, b.badge_type, b.status AS badge_status,
         b.valid_from, b.valid_until, b.created_by AS badge_created_by,
         b.created_at AS badge_created_at, b.updated_at AS badge_updated_at
  FROM users u
  LEFT JOIN companies c ON c.id = u.company_id
  LEFT JOIN badges b ON b.user_id = u.id
`;

export function getBadgeOwnerById(db, userId) {
  const row = db
    .prepare(`${BADGEOWNER_SELECT} WHERE u.id = ? AND u.role = 'BADGEOWNER'`)
    .get(userId);
  return formatBadgeOwnerRow(db, row);
}

export function listBadgeOwners(db, { companyId = null, search = null, status = null } = {}) {
  const conditions = [`u.role = 'BADGEOWNER'`];
  const params = [];

  if (companyId !== null) {
    conditions.push('u.company_id = ?');
    params.push(companyId);
  }

  if (search && search.trim()) {
    const term = `%${search.trim().toLowerCase()}%`;
    conditions.push(`(
      LOWER(u.first_name || ' ' || u.last_name) LIKE ?
      OR LOWER(u.email) LIKE ?
      OR LOWER(COALESCE(b.badge_code, '')) LIKE ?
      OR LOWER(COALESCE(c.name, '')) LIKE ?
    )`);
    params.push(term, term, term, term);
  }

  const rows = db
    .prepare(`${BADGEOWNER_SELECT} WHERE ${conditions.join(' AND ')} ORDER BY u.last_name, u.first_name`)
    .all(...params);

  let result = rows.map((row) => formatBadgeOwnerRow(db, row));

  if (status && status.trim()) {
    const targetStatus = status.trim().toUpperCase();
    result = result.filter(
      (item) => item.badge && item.badge.effective_status === targetStatus
    );
  }

  return result;
}

/**
 * Controleert of alle opgegeven server_room_ids bestaan en tot het juiste bedrijf behoren,
 * en vervangt daarna de koppelingen voor de badge.
 * Moet binnen een actieve transactie worden aangeroepen (of eigen transactie beheren).
 */
export function replaceBadgeServerRooms(db, { badgeId, ownerCompanyId, serverRoomIds, grantedBy }) {
  if (!Array.isArray(serverRoomIds)) {
    const err = new Error('server_room_ids moet een array van serverruimte-IDs zijn.');
    err.status = 400;
    throw err;
  }

  const uniqueIds = [...new Set(serverRoomIds.map((id) => parsePositiveInt(id)))];
  if (uniqueIds.some((id) => id === null)) {
    const err = new Error('Alle server_room_ids moeten geldige positieve gehele getallen zijn.');
    err.status = 400;
    throw err;
  }

  if (uniqueIds.length > 0) {
    const placeholders = uniqueIds.map(() => '?').join(', ');
    const rooms = db
      .prepare(`SELECT id, code, company_id FROM server_rooms WHERE id IN (${placeholders})`)
      .all(...uniqueIds);

    if (rooms.length !== uniqueIds.length) {
      const foundIds = new Set(rooms.map((r) => r.id));
      const missing = uniqueIds.filter((id) => !foundIds.has(id));
      const err = new Error(`Serverruimte(s) niet gevonden: ${missing.join(', ')}.`);
      err.status = 404;
      throw err;
    }

    const unauthorizedRooms = rooms.filter((r) => r.company_id !== ownerCompanyId);
    if (unauthorizedRooms.length > 0) {
      const codes = unauthorizedRooms.map((r) => r.code).join(', ');
      const err = new Error(
        `Toewijzing geweigerd: serverruimte(s) (${codes}) behoren niet tot het bedrijf van deze badgeowner.`
      );
      err.status = 403;
      throw err;
    }
  }

  db.prepare('DELETE FROM badge_server_rooms WHERE badge_id = ?').run(badgeId);

  const insertStmt = db.prepare(`
    INSERT INTO badge_server_rooms (badge_id, server_room_id, granted_by)
    VALUES (?, ?, ?)
  `);

  for (const roomId of uniqueIds) {
    insertStmt.run(badgeId, roomId, grantedBy);
  }
}

export function handleSqliteError(err, res, next) {
  if (err && typeof err.message === 'string') {
    if (err.message.includes('UNIQUE constraint failed')) {
      return res.status(409).json({
        error: 'Er bestaat al een record met deze unieke waarde (bijv. e-mailadres, naam of code).',
      });
    }
    if (err.message.includes('FOREIGN KEY constraint failed')) {
      return res.status(409).json({
        error: 'Actie geweigerd vanwege gekoppelde gegevens (verwijder of ontkoppel eerst afhankelijke records).',
      });
    }
    if (err.message.includes('CHECK constraint failed')) {
      return res.status(400).json({
        error: 'Ongeldige combinatie van velden (controleer rol, bedrijf, badgetype of einddatum).',
      });
    }
  }
  return next(err);
}
