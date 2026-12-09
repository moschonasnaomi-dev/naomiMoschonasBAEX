/**
 * End-to-end integratietests voor de Express API (`npm test` in `api/`).
 *
 * Draait met de ingebouwde Node.js testrunner (`node:test`) tegen een volledig
 * geïsoleerde testdatabase (`test-datacenter.sqlite`) en een echte HTTP-server op
 * een vrije poort (`listen(0)`), zodat ook middleware, headers, RBAC, transacties
 * en rate limiting realistisch worden getest.
 */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const backendRoot = path.resolve(__dirname, '..', '..');
const testDbPath = path.join(backendRoot, 'data', 'test-datacenter.sqlite');

process.env.DB_PATH = testDbPath;
process.env.SCANNER_API_KEY = 'test-scanner-secret';

// Seed de geïsoleerde testdatabase voordat de app geladen wordt
execFileSync(process.execPath, [path.join(backendRoot, 'src', 'db', 'seed.js')], {
  env: { ...process.env, DB_PATH: testDbPath },
  stdio: 'pipe',
});

const { default: app } = await import('../app.js');
const { initializeDatabase, closeDatabase } = await import('../db/database.js');

let server;
let baseUrl;
const tokens = {};

async function api(route, { method = 'GET', token = null, body = null, headers = {} } = {}) {
  const reqHeaders = { ...headers };
  if (token) reqHeaders.Authorization = `Bearer ${token}`;
  if (body !== null) reqHeaders['Content-Type'] = 'application/json';

  const res = await fetch(`${baseUrl}${route}`, {
    method,
    headers: reqHeaders,
    body: body !== null ? JSON.stringify(body) : undefined,
  });

  const data = await res.json();
  return { status: res.status, data };
}

async function login(email) {
  const res = await api('/api/auth/login', {
    method: 'POST',
    body: { email, password: 'Password123!' },
  });
  assert.equal(res.status, 200, `Login mislukt voor ${email}`);
  return res.data.token;
}

before(async () => {
  initializeDatabase();
  await new Promise((resolve) => {
    server = app.listen(0, () => {
      baseUrl = `http://127.0.0.1:${server.address().port}`;
      resolve();
    });
  });

  tokens.superadmin = await login('superadmin@datacenter.local');
  tokens.noc = await login('noc@datacenter.local');
  tokens.security = await login('security@datacenter.local');
  tokens.clientCc = await login('client.cloudcore@datacenter.local');
  tokens.clientFs = await login('client.finsecure@datacenter.local');
  tokens.badgeowner = await login('jan.devries@cloudcore.example');
});

after(async () => {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  closeDatabase();
  for (const suffix of ['', '-wal', '-shm']) {
    const file = `${testDbPath}${suffix}`;
    if (fs.existsSync(file)) fs.unlinkSync(file);
  }
});

test('SUPERADMIN heeft volledige toegang tot locaties, companies en gebruikers', async () => {
  const dcRes = await api('/api/datacenters', {
    method: 'POST',
    token: tokens.superadmin,
    body: {
      name: 'Rotterdam West DC',
      code: 'DC-RTM-01',
      city: 'Rotterdam',
      country: 'Nederland',
      address: 'Havenstraat 50, Rotterdam',
    },
  });
  assert.equal(dcRes.status, 201);
  const dcId = dcRes.data.datacenter.id;

  const hallRes = await api('/api/halls', {
    method: 'POST',
    token: tokens.superadmin,
    body: { datacenter_id: dcId, name: 'Zaal C', code: 'RTM1-HC', floor: 'Begane grond' },
  });
  assert.equal(hallRes.status, 201);
  const hallId = hallRes.data.hall.id;

  const roomRes = await api('/api/server-rooms', {
    method: 'POST',
    token: tokens.superadmin,
    body: { hall_id: hallId, company_id: 1, name: 'Temp Room', code: 'RTM1-HC-SR99' },
  });
  assert.equal(roomRes.status, 201);

  const delDc = await api(`/api/datacenters/${dcId}`, {
    method: 'DELETE',
    token: tokens.superadmin,
  });
  assert.equal(delDc.status, 200);
});

test('NOC_ADMIN kan clients & badgeowners beheren maar geen locaties of interne admins', async () => {
  // Geblokkeerd op locaties lezen of beheren
  const dcListAttempt = await api('/api/datacenters', { token: tokens.noc });
  assert.equal(dcListAttempt.status, 403);

  const dcDetailAttempt = await api('/api/datacenters/1', { token: tokens.noc });
  assert.equal(dcDetailAttempt.status, 403);

  const hallListAttempt = await api('/api/halls', { token: tokens.noc });
  assert.equal(hallListAttempt.status, 403);

  const hallDetailAttempt = await api('/api/halls/1', { token: tokens.noc });
  assert.equal(hallDetailAttempt.status, 403);

  const dcAttempt = await api('/api/datacenters', {
    method: 'POST',
    token: tokens.noc,
    body: { name: 'X', code: 'X', city: 'X', country: 'X', address: 'X' },
  });
  assert.equal(dcAttempt.status, 403);

  // Geblokkeerd op scannermeldingen en scannerverificatie met een gebruikers-token
  const scannerLogsAttempt = await api('/api/scanners/logs', { token: tokens.noc });
  assert.equal(scannerLogsAttempt.status, 403);

  const scannerVerifyAttempt = await api('/api/scanners/verify', {
    method: 'POST',
    token: tokens.noc,
    body: { badge_code: 'BDG-CC-1001', server_room_code: 'AMS1-HA-SR01' },
  });
  assert.equal(scannerVerifyAttempt.status, 403);

  // Geblokkeerd op aanmaken SUPERADMIN of SECURITY
  const adminAttempt = await api('/api/users', {
    method: 'POST',
    token: tokens.noc,
    body: {
      email: 'fake.admin@datacenter.local',
      password: 'Password123!',
      role: 'SECURITY',
      first_name: 'Fake',
      last_name: 'Sec',
    },
  });
  assert.equal(adminAttempt.status, 403);

  // Wel toegestaan: CLIENT aanmaken en verwijderen
  const createClient = await api('/api/users', {
    method: 'POST',
    token: tokens.noc,
    body: {
      email: 'client.extra@datacenter.local',
      password: 'Password123!',
      role: 'CLIENT',
      first_name: 'Extra',
      last_name: 'Client',
      company_id: 2,
    },
  });
  assert.equal(createClient.status, 201);

  const deleteClient = await api(`/api/users/${createClient.data.user.id}`, {
    method: 'DELETE',
    token: tokens.noc,
  });
  assert.equal(deleteClient.status, 200);
});

test('SECURITY heeft uitsluitend read-only toegang tot badgeowners en logs', async () => {
  const listRes = await api('/api/badgeowners', { token: tokens.security });
  assert.equal(listRes.status, 200);
  assert.ok(listRes.data.badgeowners.length >= 5);

  const logsRes = await api('/api/scanners/logs', { token: tokens.security });
  assert.equal(logsRes.status, 200);

  const profileUpdateAttempt = await api('/api/profile', {
    method: 'PUT',
    token: tokens.security,
    body: { first_name: 'Changed' },
  });
  assert.equal(profileUpdateAttempt.status, 403);

  const scannerVerifyAttempt = await api('/api/scanners/verify', {
    method: 'POST',
    token: tokens.security,
    body: { badge_code: 'BDG-CC-1001', server_room_code: 'AMS1-HA-SR01' },
  });
  assert.equal(scannerVerifyAttempt.status, 403);

  const patchAttempt = await api('/api/badgeowners/1', {
    method: 'PATCH',
    token: tokens.security,
    body: { first_name: 'Changed' },
  });
  assert.equal(patchAttempt.status, 403);

  // Geblokkeerd op mutaties en andere resources
  const createAttempt = await api('/api/badgeowners', {
    method: 'POST',
    token: tokens.security,
    body: {
      email: 'nope@cloudcore.example',
      password: 'Password123!',
      first_name: 'No',
      last_name: 'Write',
      company_id: 1,
    },
  });
  assert.equal(createAttempt.status, 403);

  const companiesAttempt = await api('/api/companies', { token: tokens.security });
  assert.equal(companiesAttempt.status, 403);

  const usersAttempt = await api('/api/users', { token: tokens.security });
  assert.equal(usersAttempt.status, 403);
});

test('CLIENT is strikt geïsoleerd tot eigen company voor badgeowners en serverruimtes', async () => {
  // Ziet alleen eigen serverruimtes, zelfs als ?company_id=2 wordt meegegeven
  const roomsRes = await api('/api/server-rooms?company_id=2', { token: tokens.clientCc });
  assert.equal(roomsRes.status, 200);
  assert.ok(roomsRes.data.server_rooms.length > 0);
  assert.ok(roomsRes.data.server_rooms.every((r) => r.company_id === 1));

  // Ziet alleen eigen badgeowners
  const boList = await api('/api/badgeowners', { token: tokens.clientCc });
  assert.equal(boList.status, 200);
  assert.ok(boList.data.badgeowners.every((b) => b.company_id === 1));

  // Haal serverruimte van FinSecure (company 2) op als superadmin
  const fsRooms = await api('/api/server-rooms?company_id=2', { token: tokens.superadmin });
  const finSecureRoomId = fsRooms.data.server_rooms[0].id;
  const cloudCoreRoomId = roomsRes.data.server_rooms[0].id;

  // FinSecure badgeowner ID ophalen
  const fsBadgeowners = await api('/api/badgeowners', { token: tokens.clientFs });
  const fsBadgeownerId = fsBadgeowners.data.badgeowners[0].id;

  // CloudCore client mag FinSecure badgeowner NIET bekijken of wijzigen
  const crossRead = await api(`/api/badgeowners/${fsBadgeownerId}`, { token: tokens.clientCc });
  assert.equal(crossRead.status, 403);

  const crossAssign = await api(`/api/badgeowners/${fsBadgeownerId}/server-rooms`, {
    method: 'PUT',
    token: tokens.clientCc,
    body: { server_room_ids: [cloudCoreRoomId] },
  });
  assert.equal(crossAssign.status, 403);

  // CloudCore client mag GEEN badgeowner aanmaken voor company 2
  const crossCreate = await api('/api/badgeowners', {
    method: 'POST',
    token: tokens.clientCc,
    body: {
      email: 'cross@finsecure.example',
      password: 'Password123!',
      first_name: 'Cross',
      last_name: 'Attempt',
      company_id: 2,
      badge_type: 'PERMANENT',
    },
  });
  assert.equal(crossCreate.status, 403);

  // Tijdelijke badge zonder einddatum wordt geweigerd (400)
  const tempWithoutEnd = await api('/api/badgeowners', {
    method: 'POST',
    token: tokens.clientCc,
    body: {
      email: 'temp.invalid@cloudcore.example',
      password: 'Password123!',
      first_name: 'Temp',
      last_name: 'Invalid',
      badge_type: 'TEMPORARY',
    },
  });
  assert.equal(tempWithoutEnd.status, 400);

  // Tijdelijke badge met geldige einddatum en eigen serverruimte aanmaken
  const futureIso = new Date(Date.now() + 7 * 86400000).toISOString();
  const validTemp = await api('/api/badgeowners', {
    method: 'POST',
    token: tokens.clientCc,
    body: {
      email: 'temp.valid@cloudcore.example',
      password: 'Password123!',
      first_name: 'Temp',
      last_name: 'Valid',
      badge_type: 'TEMPORARY',
      valid_until: futureIso,
      server_room_ids: [cloudCoreRoomId],
    },
  });
  assert.equal(validTemp.status, 201);
  const newBoId = validTemp.data.badgeowner.id;

  // Proberen FinSecure serverruimte toe te wijzen aan eigen badgeowner -> 403
  const illegalRoomAssign = await api(`/api/badgeowners/${newBoId}/server-rooms`, {
    method: 'PUT',
    token: tokens.clientCc,
    body: { server_room_ids: [cloudCoreRoomId, finSecureRoomId] },
  });
  assert.equal(illegalRoomAssign.status, 403);

  // Opruimen
  const delRes = await api(`/api/badgeowners/${newBoId}`, {
    method: 'DELETE',
    token: tokens.clientCc,
  });
  assert.equal(delRes.status, 200);
});

test('BADGEOWNER kan uitsluitend eigen persoonlijke gegevens aanpassen', async () => {
  const meRes = await api('/api/profile', { token: tokens.badgeowner });
  assert.equal(meRes.status, 200);
  assert.equal(meRes.data.profile.badge.badge_code, 'BDG-CC-1001');

  // Persoonlijke gegevens aanpassen lukt
  const updateOk = await api('/api/profile', {
    method: 'PUT',
    token: tokens.badgeowner,
    body: { first_name: 'Jan-Willem', phone: '+31 6 9999 8888' },
  });
  assert.equal(updateOk.status, 200);
  assert.equal(updateOk.data.profile.first_name, 'Jan-Willem');

  // Poging om eigen rol of badge status aan te passen -> 403
  const tamperRole = await api('/api/profile', {
    method: 'PUT',
    token: tokens.badgeowner,
    body: { role: 'SUPERADMIN' },
  });
  assert.equal(tamperRole.status, 403);

  const tamperBadge = await api('/api/profile', {
    method: 'PUT',
    token: tokens.badgeowner,
    body: { status: 'ACTIVE', server_room_ids: [1, 2, 3] },
  });
  assert.equal(tamperBadge.status, 403);

  // Geen toegang tot management routes
  const boList = await api('/api/badgeowners', { token: tokens.badgeowner });
  assert.equal(boList.status, 403);
});

test('Entry point scanner (POST /api/scanners/verify) controleert alle toegangsregels', async () => {
  const scannerHeaders = { 'x-scanner-api-key': 'test-scanner-secret' };

  // Zonder auth/api-key -> 401
  const noAuth = await api('/api/scanners/verify', {
    method: 'POST',
    body: { badge_code: 'BDG-CC-1001', server_room_code: 'AMS1-HA-SR01' },
  });
  assert.equal(noAuth.status, 401);

  // Client JWT zonder scanner-key -> 403
  const clientScanner = await api('/api/scanners/verify', {
    method: 'POST',
    token: tokens.clientCc,
    body: { badge_code: 'BDG-CC-1001', server_room_code: 'AMS1-HA-SR01' },
  });
  assert.equal(clientScanner.status, 403);

  // 1. Actieve permanente badge + toegewezen ruimte -> TOEGANG VERLEEND
  const grantedPerm = await api('/api/scanners/verify', {
    method: 'POST',
    headers: scannerHeaders,
    body: { badge_code: 'BDG-CC-1001', server_room_code: 'AMS1-HA-SR01' },
  });
  assert.equal(grantedPerm.status, 200);
  assert.equal(grantedPerm.data.granted, true);
  assert.equal(grantedPerm.data.code, 'ACCESS_GRANTED');

  // 2. Actieve permanente badge + NIET-toegewezen ruimte van EIGEN bedrijf -> GEWEIGERD
  const deniedUnassigned = await api('/api/scanners/verify', {
    method: 'POST',
    headers: scannerHeaders,
    body: { badge_code: 'BDG-CC-1001', server_room_code: 'AMS1-HB-SR01' },
  });
  assert.equal(deniedUnassigned.status, 200);
  assert.equal(deniedUnassigned.data.granted, false);
  assert.equal(deniedUnassigned.data.code, 'ROOM_ACCESS_DENIED');

  // 3. Actieve permanente badge + ruimte van ANDER bedrijf -> GEWEIGERD
  const deniedCompany = await api('/api/scanners/verify', {
    method: 'POST',
    headers: scannerHeaders,
    body: { badge_code: 'BDG-CC-1001', server_room_code: 'AMS1-HA-SR02' },
  });
  assert.equal(deniedCompany.status, 200);
  assert.equal(deniedCompany.data.granted, false);
  assert.equal(deniedCompany.data.code, 'COMPANY_MISMATCH');

  // 4. Actieve tijdelijke badge (nog geldig) + toegewezen ruimte -> TOEGANG VERLEEND
  const grantedTemp = await api('/api/scanners/verify', {
    method: 'POST',
    headers: scannerHeaders,
    body: { badge_code: 'BDG-CC-1002', server_room_code: 'AMS1-HA-SR01' },
  });
  assert.equal(grantedTemp.status, 200);
  assert.equal(grantedTemp.data.granted, true);
  assert.equal(grantedTemp.data.code, 'ACCESS_GRANTED');

  // 5. Verlopen tijdelijke badge -> GEWEIGERD (BADGE_EXPIRED)
  const deniedExpired = await api('/api/scanners/verify', {
    method: 'POST',
    headers: scannerHeaders,
    body: { badge_code: 'BDG-CC-1003', server_room_code: 'AMS1-HB-SR01' },
  });
  assert.equal(deniedExpired.status, 200);
  assert.equal(deniedExpired.data.granted, false);
  assert.equal(deniedExpired.data.code, 'BADGE_EXPIRED');

  // 6. Ingetrokken badge (REVOKED) -> GEWEIGERD (BADGE_INACTIVE)
  const deniedRevoked = await api('/api/scanners/verify', {
    method: 'POST',
    headers: scannerHeaders,
    body: { badge_code: 'BDG-FS-2002', server_room_code: 'BRU1-HA-SR02' },
  });
  assert.equal(deniedRevoked.status, 200);
  assert.equal(deniedRevoked.data.granted, false);
  assert.equal(deniedRevoked.data.code, 'BADGE_INACTIVE');

  // 7. Onbekende badge -> GEWEIGERD (BADGE_NOT_FOUND)
  const unknownBadge = await api('/api/scanners/verify', {
    method: 'POST',
    headers: scannerHeaders,
    body: { badge_code: 'BDG-UNKNOWN-999', server_room_code: 'AMS1-HA-SR01' },
  });
  assert.equal(unknownBadge.status, 200);
  assert.equal(unknownBadge.data.granted, false);
  assert.equal(unknownBadge.data.code, 'BADGE_NOT_FOUND');

  // 8. Onbekende serverruimte -> 404 (ROOM_NOT_FOUND)
  const unknownRoom = await api('/api/scanners/verify', {
    method: 'POST',
    headers: scannerHeaders,
    body: { badge_code: 'BDG-CC-1001', server_room_code: 'DOES-NOT-EXIST' },
  });
  assert.equal(unknownRoom.status, 404);
  assert.equal(unknownRoom.data.granted, false);
  assert.equal(unknownRoom.data.code, 'ROOM_NOT_FOUND');
});

test('Toegangslogs ondersteunen filters, paginatie en CSV compliance-export', async () => {
  // Filter op alleen geweigerd + paginatie (pagina 1 & pagina 2 overlappen niet)
  const deniedPage1 = await api('/api/scanners/logs?granted=false&limit=3&offset=0', {
    token: tokens.security,
  });
  assert.equal(deniedPage1.status, 200);
  assert.ok(deniedPage1.data.total >= 6);
  assert.equal(deniedPage1.data.limit, 3);
  assert.equal(deniedPage1.data.offset, 0);
  assert.equal(deniedPage1.data.logs.length, 3);
  assert.ok(deniedPage1.data.logs.every((log) => log.granted === false));
  assert.ok(deniedPage1.data.logs.every((log) => log.scanned_at.endsWith('Z')));

  const deniedPage2 = await api('/api/scanners/logs?granted=false&limit=3&offset=3', {
    token: tokens.security,
  });
  assert.equal(deniedPage2.status, 200);
  assert.equal(deniedPage2.data.total, deniedPage1.data.total);
  const page1Ids = new Set(deniedPage1.data.logs.map((l) => l.id));
  assert.ok(deniedPage2.data.logs.every((l) => !page1Ids.has(l.id)));

  // Filter op badge_code (case-insensitive & partial)
  const badgeFilterRes = await api('/api/scanners/logs?badge_code=bdg-cc-1003', {
    token: tokens.superadmin,
  });
  assert.equal(badgeFilterRes.status, 200);
  assert.ok(badgeFilterRes.data.logs.length >= 3);
  assert.ok(badgeFilterRes.data.logs.every((log) => log.badge_code === 'BDG-CC-1003'));

  // Filter op server_room_id
  const roomsRes = await api('/api/server-rooms', { token: tokens.superadmin });
  const targetRoom = roomsRes.data.server_rooms.find((r) => r.code === 'AMS1-HA-SR01');
  const roomLogsRes = await api(`/api/scanners/logs?server_room_id=${targetRoom.id}`, {
    token: tokens.superadmin,
  });
  assert.equal(roomLogsRes.status, 200);
  assert.ok(roomLogsRes.data.logs.length >= 1);
  assert.ok(roomLogsRes.data.logs.every((log) => log.server_room_id === targetRoom.id));

  // Filter op datumbereik (from / to)
  const today = new Date().toISOString().slice(0, 10);
  const todayLogs = await api(`/api/scanners/logs?from=${today}&to=${today}`, {
    token: tokens.security,
  });
  assert.equal(todayLogs.status, 200);
  assert.ok(todayLogs.data.total >= 1);

  const futureLogs = await api('/api/scanners/logs?from=2099-01-01&to=2099-12-31', {
    token: tokens.security,
  });
  assert.equal(futureLogs.status, 200);
  assert.equal(futureLogs.data.total, 0);
  assert.equal(futureLogs.data.logs.length, 0);

  // Zoekfilter op reden/badge
  const searchRes = await api('/api/scanners/logs?search=verlopen', {
    token: tokens.superadmin,
  });
  assert.equal(searchRes.status, 200);
  assert.ok(searchRes.data.logs.length >= 1);

  // Ongeldige filters geven 400
  const invalidGranted = await api('/api/scanners/logs?granted=maybe', { token: tokens.security });
  assert.equal(invalidGranted.status, 400);
  const invalidRoom = await api('/api/scanners/logs?server_room_id=abc', { token: tokens.security });
  assert.equal(invalidRoom.status, 400);
  const invalidFrom = await api('/api/scanners/logs?from=geen-datum', { token: tokens.security });
  assert.equal(invalidFrom.status, 400);
  const invalidOffset = await api('/api/scanners/logs?offset=-5', { token: tokens.security });
  assert.equal(invalidOffset.status, 400);

  // CSV formula-injection beveiliging bij verdachte badge-code
  const formulaBadge = '=SUM(1+1)';
  await api('/api/scanners/verify', {
    method: 'POST',
    headers: { 'x-scanner-api-key': 'test-scanner-secret' },
    body: { badge_code: formulaBadge, server_room_code: 'AMS1-HA-SR01' },
  });

  // CSV export voor SECURITY werkt, bevat UTF-8 CSV header en neutraliseert formule-injectie
  const csvRes = await fetch(`${baseUrl}/api/scanners/logs/export?granted=false`, {
    headers: { Authorization: `Bearer ${tokens.security}` },
  });
  assert.equal(csvRes.status, 200);
  assert.ok((csvRes.headers.get('content-type') || '').includes('text/csv'));
  assert.ok((csvRes.headers.get('content-disposition') || '').includes('toegangslogs-'));
  const csvBody = await csvRes.text();
  assert.ok(csvBody.includes('Badge-code'));
  assert.ok(csvBody.includes('GEWEIGERD'));
  assert.ok(!csvBody.includes(',VERLEEND,'));
  assert.ok(csvBody.includes("'=SUM(1+1)"));

  // CLIENT en NOC_ADMIN mogen geen CSV exporteren (403)
  const clientExport = await api('/api/scanners/logs/export', { token: tokens.clientCc });
  assert.equal(clientExport.status, 403);
  const nocExport = await api('/api/scanners/logs/export', { token: tokens.noc });
  assert.equal(nocExport.status, 403);
});

test('Dashboard analytics, noodstop/verlenging en plattegrond-endpoints werken met tenant-isolatie', async () => {
  // Analytics beschikbaar voor zowel SUPERADMIN als SECURITY (read-only)
  const analyticsRes = await api('/api/scanners/analytics', { token: tokens.superadmin });
  assert.equal(analyticsRes.status, 200);
  assert.equal(analyticsRes.data.daily_activity.length, 7);
  assert.equal(
    analyticsRes.data.totals.granted_scans + analyticsRes.data.totals.denied_scans,
    analyticsRes.data.totals.total_scans
  );
  assert.ok(analyticsRes.data.expiring_badges.some((b) => b.badge_code === 'BDG-CC-1002'));
  assert.ok(analyticsRes.data.suspicious_alerts.length >= 1);
  assert.ok(analyticsRes.data.datacenter_occupancy.length >= 2);

  const securityAnalytics = await api('/api/scanners/analytics', { token: tokens.security });
  assert.equal(securityAnalytics.status, 200);

  // Geblokkeerd voor CLIENT, NOC_ADMIN en BADGEOWNER
  const clientAnalytics = await api('/api/scanners/analytics', { token: tokens.clientCc });
  assert.equal(clientAnalytics.status, 403);
  const nocAnalytics = await api('/api/scanners/analytics', { token: tokens.noc });
  assert.equal(nocAnalytics.status, 403);
  const boAnalytics = await api('/api/scanners/analytics', { token: tokens.badgeowner });
  assert.equal(boAnalytics.status, 403);

  // Verlengen van bijna-verlopen tijdelijke badge (BDG-CC-1002) haalt deze uit de 7-dagen radar
  const expiringSara = analyticsRes.data.expiring_badges.find((b) => b.badge_code === 'BDG-CC-1002');
  const extendedIso = new Date(Date.now() + 45 * 86400000).toISOString();
  const extendRes = await api(`/api/badgeowners/${expiringSara.badgeowner_id}`, {
    method: 'PUT',
    token: tokens.superadmin,
    body: { badge_type: 'TEMPORARY', valid_until: extendedIso },
  });
  assert.equal(extendRes.status, 200);

  const afterExtendAnalytics = await api('/api/scanners/analytics', { token: tokens.superadmin });
  assert.ok(!afterExtendAnalytics.data.expiring_badges.some((b) => b.badge_code === 'BDG-CC-1002'));

  // PENDING badge (startdatum in toekomst) mag NIET als actieve badge tellen in datacenter_occupancy
  const dcAmsBefore = afterExtendAnalytics.data.datacenter_occupancy.find(
    (d) => d.code === 'DC-AMS-01'
  );
  const pendingBo = await api('/api/badgeowners', {
    method: 'POST',
    token: tokens.superadmin,
    body: {
      email: 'pending.analytics@cloudcore.example',
      password: 'Password123!',
      first_name: 'Pending',
      last_name: 'Badge',
      company_id: 1,
      badge_type: 'PERMANENT',
      valid_from: new Date(Date.now() + 7 * 86400000).toISOString(),
      server_room_ids: [1],
    },
  });
  assert.equal(pendingBo.status, 201);
  const analyticsWithPending = await api('/api/scanners/analytics', { token: tokens.superadmin });
  const dcAmsAfter = analyticsWithPending.data.datacenter_occupancy.find(
    (d) => d.code === 'DC-AMS-01'
  );
  assert.equal(dcAmsAfter.active_badges, dcAmsBefore.active_badges);
  await api(`/api/badgeowners/${pendingBo.data.badgeowner.id}`, {
    method: 'DELETE',
    token: tokens.superadmin,
  });

  // Serverruimtes bevatten active_badge_count & assigned_badge_count voor de visuele plattegrond
  const ccRooms = await api('/api/server-rooms', { token: tokens.clientCc });
  assert.equal(ccRooms.status, 200);
  const ownRoom = ccRooms.data.server_rooms[0];
  assert.equal(typeof ownRoom.active_badge_count, 'number');
  assert.equal(typeof ownRoom.assigned_badge_count, 'number');

  // CLIENT mag badges voor eigen serverruimte inzien
  const ownBadges = await api(`/api/server-rooms/${ownRoom.id}/badges`, {
    token: tokens.clientCc,
  });
  assert.equal(ownBadges.status, 200);
  assert.ok(Array.isArray(ownBadges.data.badges));
  assert.ok(ownBadges.data.badges.length >= 1);

  // CLIENT krijgt 403 voor serverruimte van ander bedrijf; SECURITY & BADGEOWNER krijgen 403
  const fsRooms = await api('/api/server-rooms?company_id=2', { token: tokens.superadmin });
  const otherRoomId = fsRooms.data.server_rooms[0].id;
  const crossBadges = await api(`/api/server-rooms/${otherRoomId}/badges`, {
    token: tokens.clientCc,
  });
  assert.equal(crossBadges.status, 403);

  const secBadges = await api(`/api/server-rooms/${ownRoom.id}/badges`, {
    token: tokens.security,
  });
  assert.equal(secBadges.status, 403);

  // Ongeldig en onbekend serverruimte-ID
  const badRoomId = await api('/api/server-rooms/abc/badges', { token: tokens.superadmin });
  assert.equal(badRoomId.status, 400);
  const missingRoom = await api('/api/server-rooms/99999/badges', { token: tokens.superadmin });
  assert.equal(missingRoom.status, 404);
});

test('Backend valideert e-mailformaat en wijst null/niet-tekst voor verplichte velden af', async () => {
  // Ongeldig e-mailformaat bij company, gebruiker, badgeowner en profiel -> 400
  const invalidCompanyEmail = await api('/api/companies', {
    method: 'POST',
    token: tokens.superadmin,
    body: { name: 'BadMail BV', contact_email: 'geen-geldig-emailadres' },
  });
  assert.equal(invalidCompanyEmail.status, 400);

  const invalidUserEmail = await api('/api/users', {
    method: 'POST',
    token: tokens.superadmin,
    body: {
      email: 'fout@zonderpunt',
      password: 'Password123!',
      role: 'SECURITY',
      first_name: 'Bad',
      last_name: 'Mail',
    },
  });
  assert.equal(invalidUserEmail.status, 400);

  const invalidBoEmail = await api('/api/badgeowners', {
    method: 'POST',
    token: tokens.clientCc,
    body: {
      email: 'niet-een-mail',
      password: 'Password123!',
      first_name: 'Bad',
      last_name: 'Owner',
    },
  });
  assert.equal(invalidBoEmail.status, 400);

  const invalidProfileEmail = await api('/api/profile', {
    method: 'PUT',
    token: tokens.badgeowner,
    body: { email: 'ongeldig' },
  });
  assert.equal(invalidProfileEmail.status, 400);

  // Expliciet null sturen voor verplichte stringvelden bij PUT mag niet als "null" opgeslagen worden -> 400
  const nullProfileName = await api('/api/profile', {
    method: 'PUT',
    token: tokens.badgeowner,
    body: { first_name: null },
  });
  assert.equal(nullProfileName.status, 400);

  const nullDatacenterName = await api('/api/datacenters/1', {
    method: 'PUT',
    token: tokens.superadmin,
    body: { name: null },
  });
  assert.equal(nullDatacenterName.status, 400);

  const nullCompanyName = await api('/api/companies/1', {
    method: 'PUT',
    token: tokens.superadmin,
    body: { name: null },
  });
  assert.equal(nullCompanyName.status, 400);

  // Ongeldige JSON-body geeft nette Nederlandse 400 i.p.v. ruwe V8-fout
  const malformedJsonRes = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{invalid-json',
  });
  assert.equal(malformedJsonRes.status, 400);
  const malformedJsonBody = await malformedJsonRes.json();
  assert.equal(malformedJsonBody.error, 'Ongeldige JSON in de request body.');

  // Wachtwoord met enkel spaties of > 72 bytes (bcrypt-limiet) wordt geweigerd (400)
  const spacePasswordRes = await api('/api/users', {
    method: 'POST',
    token: tokens.superadmin,
    body: {
      email: 'spaces@datacenter.local',
      password: '      ',
      role: 'SECURITY',
      first_name: 'Space',
      last_name: 'Pass',
    },
  });
  assert.equal(spacePasswordRes.status, 400);

  const tooLongPasswordRes = await api('/api/users', {
    method: 'POST',
    token: tokens.superadmin,
    body: {
      email: 'toolong@datacenter.local',
      password: 'A'.repeat(73),
      role: 'SECURITY',
      first_name: 'Long',
      last_name: 'Pass',
    },
  });
  assert.equal(tooLongPasswordRes.status, 400);

  // Verifieer dat bestaande profielnaam onaangetast bleef
  const profileAfter = await api('/api/profile', { token: tokens.badgeowner });
  assert.equal(profileAfter.status, 200);
  assert.notEqual(profileAfter.data.profile.first_name, 'null');
});

test('Security hardening: headers, payload-limiet, pre-route SECURITY guard, timingSafeEqual en login rate limiting', async () => {
  // 1. Security headers en afwezige x-powered-by
  const healthRes = await fetch(`${baseUrl}/api/health`);
  assert.equal(healthRes.status, 200);
  assert.equal(healthRes.headers.get('x-powered-by'), null);
  assert.equal(healthRes.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(healthRes.headers.get('x-frame-options'), 'DENY');
  assert.equal(healthRes.headers.get('referrer-policy'), 'no-referrer');

  // 2. Payload > 100kb wordt geweigerd met 413
  const hugePayload = { note: 'A'.repeat(120 * 1024) };
  const largeRes = await api('/api/auth/login', {
    method: 'POST',
    body: hugePayload,
  });
  assert.equal(largeRes.status, 413);

  // 3. Pre-route SECURITY read-only guard blokkeert ook onbekende muterende routes direct met 403
  const secUnknownPost = await api('/api/onbekend-pad', {
    method: 'POST',
    token: tokens.security,
    body: { test: true },
  });
  assert.equal(secUnknownPost.status, 403);

  // 4. Timing-safe scanner API-key weigert zowel kortere als even lange foutieve sleutels met 401
  const wrongShortKey = await api('/api/scanners/verify', {
    method: 'POST',
    headers: { 'x-scanner-api-key': 'kort' },
    body: { badge_code: 'BDG-CC-1001', server_room_code: 'AMS1-HA-SR01' },
  });
  assert.equal(wrongShortKey.status, 401);

  const wrongSameLengthKey = await api('/api/scanners/verify', {
    method: 'POST',
    headers: { 'x-scanner-api-key': 'test-scanner-secreX' },
    body: { badge_code: 'BDG-CC-1001', server_room_code: 'AMS1-HA-SR01' },
  });
  assert.equal(wrongSameLengthKey.status, 401);

  // 5. Brute-force rate limiting op POST /api/auth/login (max 10 pogingen -> 11e geeft 429 + Retry-After)
  const bruteEmail = 'bruteforce.target@datacenter.local';
  for (let i = 0; i < 10; i += 1) {
    const attempt = await api('/api/auth/login', {
      method: 'POST',
      body: { email: bruteEmail, password: 'WrongPassword!' },
    });
    assert.equal(attempt.status, 401, `Poging ${i + 1} moet 401 geven`);
  }

  const blockedRes = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: bruteEmail, password: 'WrongPassword!' }),
  });
  assert.equal(blockedRes.status, 429);
  assert.ok(Number(blockedRes.headers.get('retry-after')) > 0);

  // X-Forwarded-For spoofing mag de rate limiter NIET kunnen omzeilen
  const spoofedRes = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Forwarded-For': '203.0.113.99',
    },
    body: JSON.stringify({ email: bruteEmail, password: 'WrongPassword!' }),
  });
  assert.equal(spoofedRes.status, 429);

  // Ander account blijft normaal kunnen inloggen
  const otherOk = await api('/api/auth/login', {
    method: 'POST',
    body: { email: 'superadmin@datacenter.local', password: 'Password123!' },
  });
  assert.equal(otherOk.status, 200);

  // 6. Productieconfiguratie (NODE_ENV=production) weigert zwakke/ontbrekende secrets bij opstart
  const { resolveEnv } = await import('../config/env.js');
  assert.throws(
    () => resolveEnv({ NODE_ENV: 'production' }),
    /JWT_SECRET/
  );
  assert.throws(
    () =>
      resolveEnv({
        NODE_ENV: 'production',
        JWT_SECRET: 'een-zeer-sterk-productie-jwt-geheim-van-minstens-32-tekens',
        SCANNER_API_KEY: 'kort',
      }),
    /SCANNER_API_KEY/
  );
  const validProd = resolveEnv({
    NODE_ENV: 'production',
    JWT_SECRET: 'een-zeer-sterk-productie-jwt-geheim-van-minstens-32-tekens',
    SCANNER_API_KEY: 'sterke-scanner-sleutel-2026',
  });
  assert.equal(validProd.isProduction, true);
});

test('Admin Audit Trail (/api/audit-logs) registreert beheermutaties, ondersteunt filters/CSV en dwingt RBAC af', async () => {
  // Maak een badgeowner aan, wijs ruimtes toe, verleng, trek in en verwijder -> elk levert een audit-event op
  const createBo = await api('/api/badgeowners', {
    method: 'POST',
    token: tokens.superadmin,
    body: {
      email: 'audit.target@cloudcore.example',
      password: 'Password123!',
      first_name: 'Audit',
      last_name: 'Target',
      company_id: 1,
      badge_code: 'BDG-AUDIT-9001',
      badge_type: 'TEMPORARY',
      valid_until: new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString(),
      server_room_ids: [1],
    },
  });
  assert.equal(createBo.status, 201);
  const auditOwnerId = createBo.data.badgeowner.id;

  // Verlengen -> EXTEND_BADGE
  const extendBo = await api(`/api/badgeowners/${auditOwnerId}`, {
    method: 'PUT',
    token: tokens.superadmin,
    body: {
      valid_until: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
    },
  });
  assert.equal(extendBo.status, 200);

  // Intrekken -> REVOKE_BADGE
  const revokeBo = await api(`/api/badgeowners/${auditOwnerId}`, {
    method: 'PUT',
    token: tokens.superadmin,
    body: { status: 'REVOKED' },
  });
  assert.equal(revokeBo.status, 200);

  // Ruimtes aanpassen -> ASSIGN_ROOMS
  const roomsBo = await api(`/api/badgeowners/${auditOwnerId}/server-rooms`, {
    method: 'PUT',
    token: tokens.superadmin,
    body: { server_room_ids: [1, 2] },
  });
  assert.equal(roomsBo.status, 200);

  // Verwijderen -> DELETE
  const deleteBo = await api(`/api/badgeowners/${auditOwnerId}`, {
    method: 'DELETE',
    token: tokens.superadmin,
  });
  assert.equal(deleteBo.status, 200);

  // SUPERADMIN kan filteren op badge-code in search en ziet alle 5 audit-acties
  const filtered = await api('/api/audit-logs?search=BDG-AUDIT-9001&entity_type=BADGEOWNER', {
    token: tokens.superadmin,
  });
  assert.equal(filtered.status, 200);
  const actions = filtered.data.logs.map((l) => l.action);
  assert.ok(actions.includes('CREATE'));
  assert.ok(actions.includes('EXTEND_BADGE'));
  assert.ok(actions.includes('REVOKE_BADGE'));
  assert.ok(actions.includes('ASSIGN_ROOMS'));
  assert.ok(actions.includes('DELETE'));

  // SECURITY mag audit-logs lezen en exporteren (read-only), maar niets muteren (403)
  const secRead = await api('/api/audit-logs?action=REVOKE_BADGE', { token: tokens.security });
  assert.equal(secRead.status, 200);
  assert.ok(secRead.data.logs.every((l) => l.action === 'REVOKE_BADGE'));

  const secExportRes = await fetch(`${baseUrl}/api/audit-logs/export?search=BDG-AUDIT-9001`, {
    headers: { Authorization: `Bearer ${tokens.security}` },
  });
  assert.equal(secExportRes.status, 200);
  assert.match(secExportRes.headers.get('content-type') || '', /text\/csv/i);
  const csvBytes = new Uint8Array(await secExportRes.arrayBuffer());
  assert.deepEqual(Array.from(csvBytes.slice(0, 3)), [0xef, 0xbb, 0xbf]);
  const csvText = new TextDecoder('utf-8').decode(csvBytes);
  assert.match(csvText, /Audit ID,Tijdstip \(UTC\)/);
  assert.match(csvText, /BDG-AUDIT-9001/);

  const secMutate = await api('/api/audit-logs', {
    method: 'DELETE',
    token: tokens.security,
  });
  assert.equal(secMutate.status, 403);

  // NOC_ADMIN, CLIENT en BADGEOWNER mogen geen audit-logs lezen (403)
  const nocAudit = await api('/api/audit-logs', { token: tokens.noc });
  assert.equal(nocAudit.status, 403);
  const clientAudit = await api('/api/audit-logs', { token: tokens.clientCc });
  assert.equal(clientAudit.status, 403);
  const boAudit = await api('/api/audit-logs', { token: tokens.badgeowner });
  assert.equal(boAudit.status, 403);
});

test('OpenAPI 3.0 specificatie (/api/openapi.json) en interactieve docs (/api/docs) zijn beschikbaar', async () => {
  const specRes = await api('/api/openapi.json');
  assert.equal(specRes.status, 200);
  assert.equal(specRes.data.openapi, '3.0.3');
  assert.ok(specRes.data.components?.securitySchemes?.bearerAuth);
  assert.ok(specRes.data.components?.securitySchemes?.scannerApiKey);
  assert.ok(specRes.data.paths['/scanners/verify']);
  assert.ok(specRes.data.paths['/audit-logs']);
  assert.ok(specRes.data.paths['/badgeowners']);

  const docsRes = await fetch(`${baseUrl}/api/docs`);
  assert.equal(docsRes.status, 200);
  assert.match(docsRes.headers.get('content-type') || '', /text\/html/i);
  const html = await docsRes.text();
  assert.match(html, /OpenAPI 3\.0\.3/);
  assert.match(html, /\/api\/openapi\.json/);
});
