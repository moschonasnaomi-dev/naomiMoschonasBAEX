-- =============================================================================
-- Relationeel databaseschema voor het Datacenter Badge Systeem (SQLite)
--
-- Belangrijkste relaties:
--   datacenters (1) -> (N) halls (1) -> (N) server_rooms (N) -> (0..1) companies
--   companies   (1) -> (N) users (CLIENT & BADGEOWNER)
--   users       (1) -> (0..1) badges (alleen voor BADGEOWNER)
--   badges      (M) <-> (N) server_rooms via koppeltabel `badge_server_rooms`
--   access_logs bewaart alle scanpogingen als onafhankelijk auditlogboek
--
-- Bedrijfsregels worden niet alleen in Express maar ook hard op databaseniveau
-- afgedwongen via FOREIGN KEY-, UNIQUE- en CHECK-constraints.
-- =============================================================================

PRAGMA foreign_keys = ON;

-- Klantbedrijven (tenants) die één of meerdere serverruimtes (cages) huren
CREATE TABLE IF NOT EXISTS companies (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  contact_email TEXT NOT NULL,
  phone TEXT,
  address TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Alle applicatiegebruikers over de 5 RBAC-rollen heen
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL, -- bcrypt-hash, nooit platte tekst
  role TEXT NOT NULL CHECK (role IN ('SUPERADMIN', 'NOC_ADMIN', 'SECURITY', 'CLIENT', 'BADGEOWNER')),
  first_name TEXT NOT NULL,
  last_name TEXT NOT NULL,
  phone TEXT,
  -- ON DELETE RESTRICT voorkomt dat een bedrijf verwijderd wordt zolang er gebruikers aan hangen
  company_id INTEGER NULL REFERENCES companies(id) ON DELETE RESTRICT,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  -- Dwingt tenant-regels af: CLIENT en BADGEOWNER horen altijd bij een bedrijf; interne rollen nooit
  CHECK (
    (role IN ('CLIENT', 'BADGEOWNER') AND company_id IS NOT NULL)
    OR (role IN ('SUPERADMIN', 'NOC_ADMIN', 'SECURITY') AND company_id IS NULL)
  )
);

-- Fysieke datacenterlocaties (hoogste niveau in de locatiehiërarchie)
CREATE TABLE IF NOT EXISTS datacenters (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  code TEXT NOT NULL UNIQUE,
  city TEXT NOT NULL,
  country TEXT NOT NULL,
  address TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Zalen binnen een datacenter (verwijderen van een datacenter verwijdert via CASCADE ook zalen)
CREATE TABLE IF NOT EXISTS halls (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  datacenter_id INTEGER NOT NULL REFERENCES datacenters(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  code TEXT NOT NULL,
  floor TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (datacenter_id, code) -- Zaalcode moet uniek zijn binnen hetzelfde datacenter
);

-- Individuele serverruimtes / cages binnen een zaal; optioneel toegewezen aan een klantbedrijf
CREATE TABLE IF NOT EXISTS server_rooms (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  hall_id INTEGER NOT NULL REFERENCES halls(id) ON DELETE CASCADE,
  -- ON DELETE SET NULL maakt een ruimte weer vrij als het gekoppelde bedrijf verdwijnt
  company_id INTEGER NULL REFERENCES companies(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  code TEXT NOT NULL UNIQUE,
  description TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Fysieke toegangsbadges (1-op-1 gekoppeld aan een gebruiker met rol BADGEOWNER)
CREATE TABLE IF NOT EXISTS badges (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  badge_code TEXT NOT NULL UNIQUE,
  badge_type TEXT NOT NULL CHECK (badge_type IN ('PERMANENT', 'TEMPORARY')),
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'INACTIVE', 'REVOKED')),
  valid_from TEXT NOT NULL DEFAULT (datetime('now')),
  valid_until TEXT NULL,
  created_by INTEGER NULL REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  -- Permanente badges hebben geen einddatum; tijdelijke badges zijn verplicht begrensd met valid_until
  CHECK (
    (badge_type = 'PERMANENT' AND valid_until IS NULL)
    OR (badge_type = 'TEMPORARY' AND valid_until IS NOT NULL)
  )
);

-- Veel-op-veel koppeltabel: bepaalt exact tot welke serverruimtes een badge toegang heeft
CREATE TABLE IF NOT EXISTS badge_server_rooms (
  badge_id INTEGER NOT NULL REFERENCES badges(id) ON DELETE CASCADE,
  server_room_id INTEGER NOT NULL REFERENCES server_rooms(id) ON DELETE CASCADE,
  granted_by INTEGER NULL REFERENCES users(id) ON DELETE SET NULL,
  granted_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (badge_id, server_room_id) -- Voorkomt dubbele toewijzingen
);

-- Auditlogboek van alle entry point scanner-verificaties (toegestaan én geweigerd)
CREATE TABLE IF NOT EXISTS access_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  badge_code TEXT NOT NULL, -- Bewaard als tekst zodat ook onbekende/verwijderde badges traceerbaar blijven
  badge_id INTEGER NULL REFERENCES badges(id) ON DELETE SET NULL,
  server_room_id INTEGER NULL REFERENCES server_rooms(id) ON DELETE SET NULL,
  granted INTEGER NOT NULL CHECK (granted IN (0, 1)),
  reason TEXT NOT NULL,
  scanned_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Beheer-auditlogboek (Admin Audit Trail): legt wie-wat-wanneer vast voor alle mutaties (ISO 27001 / compliance)
CREATE TABLE IF NOT EXISTS audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_id INTEGER NULL REFERENCES users(id) ON DELETE SET NULL,
  actor_email TEXT NOT NULL, -- Snapshot zodat logs intact blijven als een beheeraccount later verdwijnt
  actor_role TEXT NOT NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id INTEGER NULL,
  entity_label TEXT NULL,
  summary TEXT NOT NULL,
  metadata_json TEXT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Indexen op veelgebruikte filter-, join- en sorteerkolommen voor snelle queries
CREATE INDEX IF NOT EXISTS idx_users_role ON users(role);
CREATE INDEX IF NOT EXISTS idx_users_company_id ON users(company_id);
CREATE INDEX IF NOT EXISTS idx_halls_datacenter_id ON halls(datacenter_id);
CREATE INDEX IF NOT EXISTS idx_server_rooms_hall_id ON server_rooms(hall_id);
CREATE INDEX IF NOT EXISTS idx_server_rooms_company_id ON server_rooms(company_id);
CREATE INDEX IF NOT EXISTS idx_badges_code ON badges(badge_code);
CREATE INDEX IF NOT EXISTS idx_badges_status ON badges(status);
CREATE INDEX IF NOT EXISTS idx_badge_server_rooms_room_id ON badge_server_rooms(server_room_id);
CREATE INDEX IF NOT EXISTS idx_access_logs_scanned_at ON access_logs(scanned_at);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON audit_logs(created_at);
CREATE INDEX IF NOT EXISTS idx_audit_logs_entity_type ON audit_logs(entity_type);
CREATE INDEX IF NOT EXISTS idx_audit_logs_action ON audit_logs(action);
CREATE INDEX IF NOT EXISTS idx_audit_logs_actor_id ON audit_logs(actor_id);
