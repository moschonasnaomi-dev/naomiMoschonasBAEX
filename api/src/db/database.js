/**
 * Databaseverbinding met de ingebouwde `node:sqlite` module van Node.js 22.
 *
 * Gebruikt een singleton-verbinding (`dbInstance`) zodat alle routes dezelfde
 * SQLite-verbinding delen en de PRAGMA-instellingen slechts één keer worden gezet.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { env } from '../config/env.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const schemaPath = path.join(__dirname, 'schema.sql');

let dbInstance = null;

/**
 * Geeft de actieve SQLite-verbinding terug (maakt deze aan als ze nog niet bestaat).
 */
export function getDb() {
  if (!dbInstance) {
    // Maak de datamap automatisch aan als deze nog niet bestaat (bijv. eerste opstart)
    const dbDir = path.dirname(env.dbPath);
    fs.mkdirSync(dbDir, { recursive: true });

    dbInstance = new DatabaseSync(env.dbPath);
    // SQLite schakelt foreign keys standaard UIT; aanzetten dwingt referentiële integriteit af
    dbInstance.exec('PRAGMA foreign_keys = ON;');
    // WAL (Write-Ahead Logging) verbetert prestaties en laat gelijktijdig lezen en schrijven toe
    dbInstance.exec('PRAGMA journal_mode = WAL;');
  }
  return dbInstance;
}

/**
 * Voert `schema.sql` uit (idempotent via `CREATE TABLE/INDEX IF NOT EXISTS`)
 * zodat alle tabellen, constraints en indexen klaarstaan bij het opstarten.
 */
export function initializeDatabase() {
  const db = getDb();
  const schemaSql = fs.readFileSync(schemaPath, 'utf-8');
  db.exec(schemaSql);
  return db;
}

/**
 * Sluit de SQLite-verbinding netjes af (o.a. gebruikt door het seed-script en integratietests).
 */
export function closeDatabase() {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }
}
