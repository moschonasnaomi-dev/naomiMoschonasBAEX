/**
 * Gedeelde validatie-, opmaak- en databasehulpfuncties voor alle API-routes.
 *
 * Centraliseert:
 * - Invoervalidatie (IDs, e-mailadressen, verplichte/optionele strings, ISO-datums)
 * - Berekening van de effectieve badgestatus (`ACTIVE`, `PENDING`, `EXPIRED`, `INACTIVE`, `REVOKED`)
 * - Ophalen en formatteren van badgeowners inclusief gekoppelde serverruimtes
 * - Tenant-veilige vervanging van serverruimte-koppelingen (`replaceBadgeServerRooms`)
 * - Vertaling van SQLite constraint-fouten naar nette HTTP 400/409 responses
 */
import crypto from 'node:crypto';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Parst een waarde naar een positief geheel getal (> 0), of `null` als dit ongeldig is. */
export function parsePositiveInt(value) {
  const num = Number(value);
  return Number.isInteger(num) && num > 0 ? num : null;
}

/** Controleert of een string een geldig e-mailformaat heeft. */
export function isValidEmail(value) {
  return typeof value === 'string' && EMAIL_REGEX.test(value.trim());
}

/**
 * Valideert een wachtwoord (min. 6 zichtbare tekens, max. 72 UTF-8 bytes i.v.m. bcrypt-limiet).
 * Retourneert een Nederlandse foutmelding of `null` als het wachtwoord geldig is.
 */
export function validatePassword(value, label = 'Wachtwoord') {
  if (typeof value !== 'string' || value.trim().length < 6) {
    return `${label} moet minimaal 6 tekens bevatten (niet alleen spaties).`;
  }
  if (Buffer.byteLength(value, 'utf8') > 72) {
    return `${label} mag maximaal 72 bytes bevatten.`;
  }
  return null;
}

/** Trimt een verplichte tekstwaarde; retourneert `null` bij niet-string of lege waarde. */
export function parseRequiredString(value) {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

/**
 * Valideert een optioneel tekstveld:
 * - `undefined`, `null` of `""` worden genormaliseerd naar `{ valid: true, value: null }`.
 * - Niet-strings (zoals objecten/nummers) geven `{ valid: false, value: null }`.
 */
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

/** Controleert of een string als geldige datum/tijd kan worden geparst. */
export function isValidIsoDate(value) {
  if (typeof value !== 'string' || !value.trim()) {
    return false;
  }
  const timestamp = Date.parse(value);
  return !Number.isNaN(timestamp);
}

/** Zet elke geldige datumstring om naar een uniforme UTC ISO-8601 string. */
export function normalizeIsoDate(value) {
  return new Date(Date.parse(value)).toISOString();
}

/**
 * Berekent de actuele ('effectieve') status van een badge op tijdstip `now`.
 *
 * Waarom apart van de opgeslagen `status`?
 * Een tijdelijke badge kan in de database nog op `ACTIVE` staan, terwijl `valid_until`
 * inmiddels verstreken is (`EXPIRED`) of `valid_from` nog in de toekomst ligt (`PENDING`).
 * Door dit dynamisch te berekenen is de status altijd 100% actueel zonder cronjob.
 */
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

/**
 * Genereert een unieke, leesbare badge-code op basis van de bedrijfsnaam
 * plus 3 cryptografisch willekeurige bytes (bijv. `BDG-CLOU-A1B2C3`).
 */
export function generateBadgeCode(companyName = 'DC') {
  const prefix = companyName
    .replace(/[^a-zA-Z0-9]/g, '')
    .toUpperCase()
    .slice(0, 4)
    .padEnd(2, 'X');
  const randomPart = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `BDG-${prefix}-${randomPart}`;
}

/**
 * Haalt alle serverruimtes op waartoe een badge toegang heeft, inclusief zaal- en datacenterinfo.
 */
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

/**
 * Vormt een gecombineerde SQL-rij (`users` + `companies` + `badges`) om naar het
 * geneste JSON-formaat dat de API en Angular-frontend verwachten.
 */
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

/** Haalt één specifieke badgeowner op (inclusief badge en serverruimtes), of `null`. */
export function getBadgeOwnerById(db, userId) {
  const row = db
    .prepare(`${BADGEOWNER_SELECT} WHERE u.id = ? AND u.role = 'BADGEOWNER'`)
    .get(userId);
  return formatBadgeOwnerRow(db, row);
}

/**
 * Haalt een gefilterde lijst badgeowners op (op bedrijf, zoekterm en/of effectieve badgestatus).
 * Gebruikt altijd geparametriseerde queries (`?`) om SQL-injectie uit te sluiten.
 */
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

  // Filter op effectieve status gebeurt in JS omdat EXPIRED/PENDING dynamisch op tijd berekend worden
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
 * Moet binnen een actieve transactie worden aangeroepen zodat bij een fout alles wordt teruggedraaid.
 */
export function replaceBadgeServerRooms(db, { badgeId, ownerCompanyId, serverRoomIds, grantedBy }) {
  if (!Array.isArray(serverRoomIds)) {
    const err = new Error('Toegewezen serverruimtes moet een lijst van serverruimte-IDs zijn.');
    err.status = 400;
    throw err;
  }

  // Dedupliceer IDs en valideer dat elk element een positief geheel getal is
  const uniqueIds = [...new Set(serverRoomIds.map((id) => parsePositiveInt(id)))];
  if (uniqueIds.some((id) => id === null)) {
    const err = new Error('Alle Toegewezen serverruimtes moeten geldige positieve gehele getallen zijn.');
    err.status = 400;
    throw err;
  }

  if (uniqueIds.length > 0) {
    const placeholders = uniqueIds.map(() => '?').join(', ');
    const rooms = db
      .prepare(`SELECT id, code, company_id FROM server_rooms WHERE id IN (${placeholders})`)
      .all(...uniqueIds);

    // Controleer of alle opgegeven serverruimte-IDs daadwerkelijk bestaan
    if (rooms.length !== uniqueIds.length) {
      const foundIds = new Set(rooms.map((r) => r.id));
      const missing = uniqueIds.filter((id) => !foundIds.has(id));
      const err = new Error(`Serverruimte(s) niet gevonden: ${missing.join(', ')}.`);
      err.status = 404;
      throw err;
    }

    // Tenant-isolatie: een badgeowner mag NOOIT toegang krijgen tot een serverruimte van een ander bedrijf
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

  // Vervang de bestaande koppelingen atomisch (binnen de omliggende transactie)
  db.prepare('DELETE FROM badge_server_rooms WHERE badge_id = ?').run(badgeId);

  const insertStmt = db.prepare(`
    INSERT INTO badge_server_rooms (badge_id, server_room_id, granted_by)
    VALUES (?, ?, ?)
  `);

  for (const roomId of uniqueIds) {
    insertStmt.run(badgeId, roomId, grantedBy);
  }
}

/**
 * Vertaalt technische SQLite-constraintfouten naar begrijpelijke HTTP-foutcodes:
 * - UNIQUE / FOREIGN KEY -> 409 Conflict
 * - CHECK constraint     -> 400 Bad Request
 * Alle andere fouten gaan door naar de centrale Express error-handler (`next(err)`).
 */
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
