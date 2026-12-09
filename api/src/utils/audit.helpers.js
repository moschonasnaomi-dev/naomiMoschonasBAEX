/**
 * Hulpfuncties voor het Admin Audit Trail (`audit_logs`).
 *
 * Elke beheermutatie (aanmaken, wijzigen, intrekken, verlengen, verwijderen of toewijzen van
 * serverruimtes) wordt via `recordAuditLog()` vastgelegd met een snapshot van de uitvoerende
 * gebruiker (`actor_email`, `actor_role`), de actie, het doelobject en gestructureerde metadata.
 * De tabel is via de API uitsluitend leesbaar (append-only) zodat de auditgeschiedenis niet
 * achteraf kan worden gemanipuleerd.
 */

/** Vaste catalogus van audit-acties zodat backend, frontend-badges en filters altijd overeenkomen. */
export const AUDIT_ACTIONS = Object.freeze({
  CREATE: 'CREATE',
  UPDATE: 'UPDATE',
  DELETE: 'DELETE',
  REVOKE_BADGE: 'REVOKE_BADGE',
  EXTEND_BADGE: 'EXTEND_BADGE',
  ASSIGN_ROOMS: 'ASSIGN_ROOMS',
  UPDATE_PROFILE: 'UPDATE_PROFILE',
});

/** Vaste lijst van domeinobjecten waarover beheermutaties worden vastgelegd. */
export const AUDIT_ENTITIES = Object.freeze({
  BADGEOWNER: 'BADGEOWNER',
  USER: 'USER',
  COMPANY: 'COMPANY',
  DATACENTER: 'DATACENTER',
  HALL: 'HALL',
  SERVER_ROOM: 'SERVER_ROOM',
  PROFILE: 'PROFILE',
});

/**
 * Schrijft een nieuwe auditgebeurtenis weg in `audit_logs` met een UTC ISO-8601 tijdstip.
 * Gebruikt nooit gevoelige velden zoals wachtwoorden of hashes in `metadata`.
 */
export function recordAuditLog(
  db,
  {
    actor,
    action,
    entityType,
    entityId = null,
    entityLabel = null,
    summary,
    metadata = null,
    createdAt = null,
  }
) {
  // Bewaar e-mailadres en rol als onveranderlijke snapshot zodat het spoor leesbaar blijft
  // zelfs als het gebruikersaccount later wordt verwijderd (actor_id wordt dan NULL via ON DELETE SET NULL)
  const actorId = actor?.id ?? null;
  const actorEmail = actor?.email ?? 'systeem@datacenter.local';
  const actorRole = actor?.role ?? 'SYSTEM';
  const timestamp = createdAt || new Date().toISOString();
  const serializedMetadata =
    metadata && Object.keys(metadata).length > 0 ? JSON.stringify(metadata) : null;

  db.prepare(`
    INSERT INTO audit_logs (
      actor_id, actor_email, actor_role, action,
      entity_type, entity_id, entity_label, summary, metadata_json, created_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    actorId,
    actorEmail,
    actorRole,
    action,
    entityType,
    entityId,
    entityLabel,
    summary,
    serializedMetadata,
    timestamp
  );
}

/**
 * Normaliseert SQLite timestamps (`YYYY-MM-DD HH:MM:SS`) naar volledige UTC ISO-8601 strings.
 */
export function normalizeTimestampToIso(value) {
  if (!value || typeof value !== 'string') return value;
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(value)) {
    return `${value.replace(' ', 'T')}.000Z`;
  }
  return value;
}

/**
 * Escapet een CSV-cel volgens RFC-4180 én beschermt tegen CSV Formula Injection (CWE-1236),
 * inclusief waarden met voorloopspaties gevolgd door `=`, `+`, `-` of `@`.
 */
export function escapeCsvCell(value) {
  const raw = value === null || value === undefined ? '' : String(value);
  const safe = /^[\t\r\n ]*[=+\-@]|^[\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}
