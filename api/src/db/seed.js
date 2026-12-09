/**
 * Database seed-script (`npm run db:seed`).
 *
 * Maakt de database volledig leeg en vult deze met realistische demonstratie- en testdata:
 * - 2 bedrijven (CloudCore NV en FinSecure BV) om multi-tenant isolatie te demonstreren
 * - 2 datacenters, 4 zalen en 7 serverruimtes (inclusief 1 vrije cage)
 * - Alle 5 gebruikersrollen (SUPERADMIN, NOC_ADMIN, SECURITY, CLIENT, BADGEOWNER)
 * - Diverse badgestatussen (PERMANENT, TEMPORARY bijna verlopen, TEMPORARY verlopen, REVOKED)
 * - 7 dagen aan toegangslogs inclusief verdachte weigeringspatronen voor het dashboard
 *
 * Relatieve datums (`daysFromNowIso` / `hoursFromNowIso`) zorgen ervoor dat de verloop-radar
 * en 24-uurs alerts altijd actueel blijven, ongeacht op welke datum het script wordt gedraaid.
 */
import bcrypt from 'bcryptjs';
import { initializeDatabase, closeDatabase } from './database.js';
import { env } from '../config/env.js';

// Uitsluitend voor lokale ontwikkeling en demo's
const DEFAULT_PASSWORD = 'Password123!';

/** Berekent een ISO-timestamp X dagen vanaf nu (negatief = in het verleden). */
function daysFromNowIso(days) {
  const date = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  return date.toISOString();
}

/** Berekent een ISO-timestamp X uur vanaf nu (voor realistische 7-daagse en 24-uurs logs). */
function hoursFromNowIso(hours) {
  const date = new Date(Date.now() + hours * 60 * 60 * 1000);
  return date.toISOString();
}

function seed() {
  const db = initializeDatabase();
  // Eén bcrypt-hash hergebruiken voor alle demo-accounts houdt het seeden snel (cost factor 10)
  const passwordHash = bcrypt.hashSync(DEFAULT_PASSWORD, 10);

  // Schakel foreign keys tijdelijk uit om alle tabellen en autoincrement-tellers schoon te resetten
  db.exec('PRAGMA foreign_keys = OFF;');
  db.exec(`
    DELETE FROM audit_logs;
    DELETE FROM access_logs;
    DELETE FROM badge_server_rooms;
    DELETE FROM badges;
    DELETE FROM server_rooms;
    DELETE FROM halls;
    DELETE FROM datacenters;
    DELETE FROM users;
    DELETE FROM companies;
    DELETE FROM sqlite_sequence;
  `);
  db.exec('PRAGMA foreign_keys = ON;');

  // 1. Companies
  const insertCompany = db.prepare(`
    INSERT INTO companies (name, contact_email, phone, address)
    VALUES (?, ?, ?, ?)
  `);

  const cloudCoreId = Number(
    insertCompany.run(
      'CloudCore NV',
      'infra@cloudcore.example',
      '+31 20 555 0101',
      'Science Park 400, Amsterdam'
    ).lastInsertRowid
  );

  const finSecureId = Number(
    insertCompany.run(
      'FinSecure BV',
      'operations@finsecure.example',
      '+32 2 555 0202',
      'Louizalaan 120, Brussel'
    ).lastInsertRowid
  );

  // 2. Datacenters
  const insertDatacenter = db.prepare(`
    INSERT INTO datacenters (name, code, city, country, address)
    VALUES (?, ?, ?, ?, ?)
  `);

  const dcAmsId = Number(
    insertDatacenter.run(
      'Amsterdam North DC',
      'DC-AMS-01',
      'Amsterdam',
      'Nederland',
      'Datacenterweg 12, 1033 Amsterdam'
    ).lastInsertRowid
  );

  const dcBruId = Number(
    insertDatacenter.run(
      'Brussels South DC',
      'DC-BRU-01',
      'Brussel',
      'België',
      'Industrielaan 88, 1070 Brussel'
    ).lastInsertRowid
  );

  // 3. Zalen (Halls)
  const insertHall = db.prepare(`
    INSERT INTO halls (datacenter_id, name, code, floor)
    VALUES (?, ?, ?, ?)
  `);

  const amsHallAId = Number(insertHall.run(dcAmsId, 'Zaal A', 'AMS1-HA', 'Verdieping 1').lastInsertRowid);
  const amsHallBId = Number(insertHall.run(dcAmsId, 'Zaal B', 'AMS1-HB', 'Verdieping 2').lastInsertRowid);
  const bruHallAId = Number(insertHall.run(dcBruId, 'Zaal A', 'BRU1-HA', 'Begane grond').lastInsertRowid);
  const bruHallBId = Number(insertHall.run(dcBruId, 'Zaal B', 'BRU1-HB', 'Verdieping 1').lastInsertRowid);

  // 4. Serverruimtes (elke company verspreid over meerdere zalen & datacenters)
  const insertServerRoom = db.prepare(`
    INSERT INTO server_rooms (hall_id, company_id, name, code, description)
    VALUES (?, ?, ?, ?, ?)
  `);

  const ccAmsHaSr1 = Number(
    insertServerRoom.run(
      amsHallAId,
      cloudCoreId,
      'CloudCore Primary Cage',
      'AMS1-HA-SR01',
      'Primaire productieracks CloudCore'
    ).lastInsertRowid
  );

  const ccAmsHbSr1 = Number(
    insertServerRoom.run(
      amsHallBId,
      cloudCoreId,
      'CloudCore Storage Cage',
      'AMS1-HB-SR01',
      'Storage- en back-upcluster CloudCore'
    ).lastInsertRowid
  );

  const ccBruHaSr1 = Number(
    insertServerRoom.run(
      bruHallAId,
      cloudCoreId,
      'CloudCore EU-South Cage',
      'BRU1-HA-SR01',
      'Redundante failover-omgeving Brussel'
    ).lastInsertRowid
  );

  const fsAmsHaSr2 = Number(
    insertServerRoom.run(
      amsHallAId,
      finSecureId,
      'FinSecure Core Banking Room',
      'AMS1-HA-SR02',
      'Hoogbeveiligde transactieservers Amsterdam'
    ).lastInsertRowid
  );

  const fsBruHaSr2 = Number(
    insertServerRoom.run(
      bruHallAId,
      finSecureId,
      'FinSecure DR Room',
      'BRU1-HA-SR02',
      'Disaster Recovery omgeving FinSecure'
    ).lastInsertRowid
  );

  const fsBruHbSr1 = Number(
    insertServerRoom.run(
      bruHallBId,
      finSecureId,
      'FinSecure Compliance Vault',
      'BRU1-HB-SR01',
      'Audit- en compliance-infrastructuur'
    ).lastInsertRowid
  );

  // Extra nog niet toegewezen serverruimte voor Superadmin beheer
  insertServerRoom.run(
    amsHallBId,
    null,
    'Beschikbare Cage B2',
    'AMS1-HB-SR02',
    'Vrije serverruimte beschikbaar voor toewijzing'
  );

  // 5. Gebruikers (alle rollen)
  const insertUser = db.prepare(`
    INSERT INTO users (email, password_hash, role, first_name, last_name, phone, company_id, is_active)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const superadminId = Number(
    insertUser.run(
      'superadmin@datacenter.local',
      passwordHash,
      'SUPERADMIN',
      'Elena',
      'Vos',
      '+31 6 1000 0001',
      null,
      1
    ).lastInsertRowid
  );

  const nocAdminId = Number(
    insertUser.run(
      'noc@datacenter.local',
      passwordHash,
      'NOC_ADMIN',
      'Bram',
      'Koster',
      '+31 6 1000 0002',
      null,
      1
    ).lastInsertRowid
  );

  insertUser.run(
    'security@datacenter.local',
    passwordHash,
    'SECURITY',
    'Nadia',
    'El Mansouri',
    '+31 6 1000 0003',
    null,
    1
  );

  // Meerdere clients binnen CloudCore NV + 1 client binnen FinSecure BV
  const clientCc1Id = Number(
    insertUser.run(
      'client.cloudcore@datacenter.local',
      passwordHash,
      'CLIENT',
      'Daan',
      'van Dijk',
      '+31 6 2000 0001',
      cloudCoreId,
      1
    ).lastInsertRowid
  );

  insertUser.run(
    'client2.cloudcore@datacenter.local',
    passwordHash,
    'CLIENT',
    'Sofie',
    'Mulder',
    '+31 6 2000 0002',
    cloudCoreId,
    1
  );

  const clientFs1Id = Number(
    insertUser.run(
      'client.finsecure@datacenter.local',
      passwordHash,
      'CLIENT',
      'Pieter',
      'De Smet',
      '+32 470 00 00 01',
      finSecureId,
      1
    ).lastInsertRowid
  );

  // Badgeowners
  const boJanId = Number(
    insertUser.run(
      'jan.devries@cloudcore.example',
      passwordHash,
      'BADGEOWNER',
      'Jan',
      'de Vries',
      '+31 6 3000 0001',
      cloudCoreId,
      1
    ).lastInsertRowid
  );

  const boSaraId = Number(
    insertUser.run(
      'sara.bakker@cloudcore.example',
      passwordHash,
      'BADGEOWNER',
      'Sara',
      'Bakker',
      '+31 6 3000 0002',
      cloudCoreId,
      1
    ).lastInsertRowid
  );

  const boTomId = Number(
    insertUser.run(
      'tom.vermeer@cloudcore.example',
      passwordHash,
      'BADGEOWNER',
      'Tom',
      'Vermeer',
      '+31 6 3000 0003',
      cloudCoreId,
      1
    ).lastInsertRowid
  );

  const boLisaId = Number(
    insertUser.run(
      'lisa.peeters@finsecure.example',
      passwordHash,
      'BADGEOWNER',
      'Lisa',
      'Peeters',
      '+32 470 00 01 01',
      finSecureId,
      1
    ).lastInsertRowid
  );

  const boMarkId = Number(
    insertUser.run(
      'mark.jansen@finsecure.example',
      passwordHash,
      'BADGEOWNER',
      'Mark',
      'Jansen',
      '+32 470 00 01 02',
      finSecureId,
      1
    ).lastInsertRowid
  );

  // 6. Badges (langdurig, actief tijdelijk, verlopen tijdelijk, en ingetrokken)
  const insertBadge = db.prepare(`
    INSERT INTO badges (user_id, badge_code, badge_type, status, valid_from, valid_until, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);

  const badgeJanId = Number(
    insertBadge.run(
      boJanId,
      'BDG-CC-1001',
      'PERMANENT',
      'ACTIVE',
      daysFromNowIso(-90),
      null,
      clientCc1Id
    ).lastInsertRowid
  );

  const badgeSaraId = Number(
    insertBadge.run(
      boSaraId,
      'BDG-CC-1002',
      'TEMPORARY',
      'ACTIVE',
      daysFromNowIso(-2),
      daysFromNowIso(4),
      clientCc1Id
    ).lastInsertRowid
  );

  const badgeTomId = Number(
    insertBadge.run(
      boTomId,
      'BDG-CC-1003',
      'TEMPORARY',
      'ACTIVE',
      daysFromNowIso(-30),
      daysFromNowIso(-5),
      clientCc1Id
    ).lastInsertRowid
  );

  const badgeLisaId = Number(
    insertBadge.run(
      boLisaId,
      'BDG-FS-2001',
      'PERMANENT',
      'ACTIVE',
      daysFromNowIso(-120),
      null,
      clientFs1Id
    ).lastInsertRowid
  );

  const badgeMarkId = Number(
    insertBadge.run(
      boMarkId,
      'BDG-FS-2002',
      'PERMANENT',
      'REVOKED',
      daysFromNowIso(-60),
      null,
      clientFs1Id
    ).lastInsertRowid
  );

  // 7. Toegang tot serverruimtes (veel-op-veel: niet elke badgeowner heeft alle ruimtes van de company)
  const insertBadgeRoom = db.prepare(`
    INSERT INTO badge_server_rooms (badge_id, server_room_id, granted_by)
    VALUES (?, ?, ?)
  `);

  // Jan (CloudCore): toegang tot 2 van de 3 CloudCore ruimtes (AMS1-HA-SR01 & BRU1-HA-SR01)
  insertBadgeRoom.run(badgeJanId, ccAmsHaSr1, clientCc1Id);
  insertBadgeRoom.run(badgeJanId, ccBruHaSr1, clientCc1Id);

  // Sara (CloudCore, tijdelijk actief): alleen toegang tot AMS1-HA-SR01
  insertBadgeRoom.run(badgeSaraId, ccAmsHaSr1, clientCc1Id);

  // Tom (CloudCore, tijdelijk verlopen): was toegewezen aan AMS1-HB-SR01
  insertBadgeRoom.run(badgeTomId, ccAmsHbSr1, clientCc1Id);

  // Lisa (FinSecure): toegang tot 2 van de 3 FinSecure ruimtes (AMS1-HA-SR02 & BRU1-HB-SR01)
  insertBadgeRoom.run(badgeLisaId, fsAmsHaSr2, clientFs1Id);
  insertBadgeRoom.run(badgeLisaId, fsBruHbSr1, clientFs1Id);

  // Mark (FinSecure, ingetrokken): had toegang tot BRU1-HA-SR02
  insertBadgeRoom.run(badgeMarkId, fsBruHaSr2, clientFs1Id);

  // 8. Voorbeeld scanner logs (verspreid over laatste 7 dagen voor dashboard-analytics & alerts)
  const insertLog = db.prepare(`
    INSERT INTO access_logs (badge_code, badge_id, server_room_id, granted, reason, scanned_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `);

  // Historische scans (dag -6 t/m dag -1)
  insertLog.run('BDG-CC-1001', badgeJanId, ccAmsHaSr1, 1, 'Toegang verleend.', hoursFromNowIso(-140));
  insertLog.run('BDG-FS-2001', badgeLisaId, fsAmsHaSr2, 1, 'Toegang verleend.', hoursFromNowIso(-136));
  insertLog.run('BDG-CC-1001', badgeJanId, ccBruHaSr1, 1, 'Toegang verleend.', hoursFromNowIso(-115));
  insertLog.run('BDG-FS-2002', badgeMarkId, fsBruHaSr2, 0, 'Badge is niet actief (REVOKED).', hoursFromNowIso(-112));
  insertLog.run('BDG-CC-1002', badgeSaraId, ccAmsHaSr1, 1, 'Toegang verleend.', hoursFromNowIso(-90));
  insertLog.run('BDG-CC-1001', badgeJanId, ccAmsHbSr1, 0, 'Badge heeft geen toegang tot deze specifieke serverruimte.', hoursFromNowIso(-86));
  insertLog.run('BDG-FS-2001', badgeLisaId, fsBruHbSr1, 1, 'Toegang verleend.', hoursFromNowIso(-68));
  insertLog.run('BDG-UNKNOWN-404', null, ccAmsHaSr1, 0, 'Onbekende badge-code.', hoursFromNowIso(-64));
  insertLog.run('BDG-CC-1001', badgeJanId, ccAmsHaSr1, 1, 'Toegang verleend.', hoursFromNowIso(-46));
  insertLog.run('BDG-CC-1002', badgeSaraId, ccAmsHaSr1, 1, 'Toegang verleend.', hoursFromNowIso(-42));
  insertLog.run('BDG-FS-2001', badgeLisaId, fsAmsHaSr2, 1, 'Toegang verleend.', hoursFromNowIso(-28));

  // Recente scans (< 24 uur): inclusief verdachte activiteit (>= 3 weigeringen) voor security alerts
  insertLog.run('BDG-CC-1001', badgeJanId, ccAmsHaSr1, 1, 'Toegang verleend.', hoursFromNowIso(-6));
  insertLog.run('BDG-CC-1002', badgeSaraId, ccAmsHaSr1, 1, 'Toegang verleend.', hoursFromNowIso(-5));
  insertLog.run('BDG-CC-1003', badgeTomId, ccAmsHbSr1, 0, 'Tijdelijke badge is verlopen.', hoursFromNowIso(-4.5));
  insertLog.run('BDG-CC-1003', badgeTomId, ccAmsHbSr1, 0, 'Tijdelijke badge is verlopen.', hoursFromNowIso(-4.2));
  insertLog.run('BDG-CC-1003', badgeTomId, ccAmsHbSr1, 0, 'Tijdelijke badge is verlopen.', hoursFromNowIso(-4));
  insertLog.run('BDG-FS-2002', badgeMarkId, fsBruHaSr2, 0, 'Badge is niet actief (REVOKED).', hoursFromNowIso(-3));
  insertLog.run('BDG-FS-2001', badgeLisaId, ccAmsHaSr1, 0, 'Serverruimte behoort niet tot het bedrijf van deze badgeowner.', hoursFromNowIso(-2.2));
  insertLog.run('BDG-FS-2001', badgeLisaId, ccAmsHaSr1, 0, 'Serverruimte behoort niet tot het bedrijf van deze badgeowner.', hoursFromNowIso(-1.6));
  insertLog.run('BDG-FS-2001', badgeLisaId, ccAmsHaSr1, 0, 'Serverruimte behoort niet tot het bedrijf van deze badgeowner.', hoursFromNowIso(-1.1));
  insertLog.run('BDG-CC-1001', badgeJanId, ccBruHaSr1, 1, 'Toegang verleend.', hoursFromNowIso(-0.5));

  // 9. Voorbeeld Admin Audit Trail (beheermutaties voor ISO 27001 / compliance-overzicht)
  const insertAudit = db.prepare(`
    INSERT INTO audit_logs (
      actor_id, actor_email, actor_role, action,
      entity_type, entity_id, entity_label, summary, metadata_json, created_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  insertAudit.run(
    superadminId,
    'superadmin@datacenter.local',
    'SUPERADMIN',
    'CREATE',
    'DATACENTER',
    dcAmsId,
    'DC-AMS-01',
    'Datacenter Amsterdam North DC (DC-AMS-01) aangemaakt.',
    JSON.stringify({ city: 'Amsterdam', country: 'Nederland' }),
    hoursFromNowIso(-168)
  );
  insertAudit.run(
    superadminId,
    'superadmin@datacenter.local',
    'SUPERADMIN',
    'CREATE',
    'SERVER_ROOM',
    ccAmsHaSr1,
    'AMS1-HA-SR01',
    'Serverruimte CloudCore Primary Cage (AMS1-HA-SR01) toegewezen aan CloudCore NV.',
    JSON.stringify({ company_id: cloudCoreId, company_name: 'CloudCore NV' }),
    hoursFromNowIso(-150)
  );
  insertAudit.run(
    nocAdminId,
    'noc@datacenter.local',
    'NOC_ADMIN',
    'CREATE',
    'USER',
    clientCc1Id,
    'client.cloudcore@datacenter.local',
    'CLIENT-account Daan van Dijk aangemaakt voor CloudCore NV.',
    JSON.stringify({ role: 'CLIENT', company_id: cloudCoreId }),
    hoursFromNowIso(-120)
  );
  insertAudit.run(
    clientCc1Id,
    'client.cloudcore@datacenter.local',
    'CLIENT',
    'CREATE',
    'BADGEOWNER',
    boSaraId,
    'BDG-CC-1002',
    'Tijdelijke badge BDG-CC-1002 aangemaakt voor Sara Bakker (CloudCore NV).',
    JSON.stringify({ badge_type: 'TEMPORARY', server_room_codes: ['AMS1-HA-SR01'] }),
    hoursFromNowIso(-48)
  );
  insertAudit.run(
    clientCc1Id,
    'client.cloudcore@datacenter.local',
    'CLIENT',
    'ASSIGN_ROOMS',
    'BADGEOWNER',
    boJanId,
    'BDG-CC-1001',
    'Serverruimtes bijgewerkt voor Jan de Vries (BDG-CC-1001): AMS1-HA-SR01, BRU1-HA-SR01.',
    JSON.stringify({ server_room_codes: ['AMS1-HA-SR01', 'BRU1-HA-SR01'] }),
    hoursFromNowIso(-30)
  );
  insertAudit.run(
    superadminId,
    'superadmin@datacenter.local',
    'SUPERADMIN',
    'REVOKE_BADGE',
    'BADGEOWNER',
    boMarkId,
    'BDG-FS-2002',
    'Badge BDG-FS-2002 (Mark Jansen, FinSecure BV) ingetrokken (REVOKED).',
    JSON.stringify({ previous_status: 'ACTIVE', new_status: 'REVOKED' }),
    hoursFromNowIso(-12)
  );
  insertAudit.run(
    boJanId,
    'jan.devries@cloudcore.example',
    'BADGEOWNER',
    'UPDATE_PROFILE',
    'PROFILE',
    boJanId,
    'jan.devries@cloudcore.example',
    'Eigen profielgegevens bijgewerkt door Jan de Vries.',
    JSON.stringify({ password_changed: false }),
    hoursFromNowIso(-2)
  );

  console.log(`Database succesvol geseed op: ${env.dbPath}`);
  console.log('\nTestaccounts (wachtwoord voor alle accounts: Password123!):');
  console.log('  SUPERADMIN : superadmin@datacenter.local');
  console.log('  NOC_ADMIN  : noc@datacenter.local');
  console.log('  SECURITY   : security@datacenter.local');
  console.log('  CLIENT (1) : client.cloudcore@datacenter.local   (CloudCore NV)');
  console.log('  CLIENT (2) : client2.cloudcore@datacenter.local  (CloudCore NV)');
  console.log('  CLIENT (3) : client.finsecure@datacenter.local   (FinSecure BV)');
  console.log('  BADGEOWNER : jan.devries@cloudcore.example       (BDG-CC-1001, PERMANENT, ACTIVE)');
  console.log('  BADGEOWNER : sara.bakker@cloudcore.example       (BDG-CC-1002, TEMPORARY, ACTIVE)');
  console.log('  BADGEOWNER : tom.vermeer@cloudcore.example       (BDG-CC-1003, TEMPORARY, VERLOPEN)');
  console.log('  BADGEOWNER : lisa.peeters@finsecure.example      (BDG-FS-2001, PERMANENT, ACTIVE)');
  console.log('  BADGEOWNER : mark.jansen@finsecure.example       (BDG-FS-2002, PERMANENT, REVOKED)');

  closeDatabase();
}

seed();
