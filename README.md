# Datacenter Badge System

Applicatie voor het beheren van datacenters, serverruimtes, bedrijven,
badgeowners en toegangscontrole. De repository bevat een Express API in `api/`
en een Angular frontend in `app/`.

## Belangrijkste functionaliteiten

- **Rolgebaseerde toegangscontrole (RBAC), security hardening & tenant-isolatie:** 5 rollen (`SUPERADMIN`, `NOC_ADMIN`, `SECURITY` strikt read-only via centrale pre-route guard, `CLIENT` geïsoleerd tot eigen bedrijf en `BADGEOWNER` enkel eigen profiel), login brute-force rate limiting (`429`), security headers (`nosniff`, `DENY`, `no-referrer`), 100 KB payload-limiet (`413`) en `crypto.timingSafeEqual` voor `x-scanner-api-key`.
- **Dashboard & Analytics (`SUPERADMIN`):** 7-daagse scan-activiteit grafiek, toegangsratio donut-chart, top weigeringsredenen, datacenter-bezettingsgraad, **verloop-radar** voor tijdelijke badges (< 7 dagen, met 1-klik +30 dagen verlengen) en **Security Alerts** bij ≥ 3 geweigerde scans binnen 24 uur (met 1-klik Noodstop/Intrekken).
- **Visuele Datacenter Plattegrond (`SUPERADMIN` & `CLIENT`):** hiërarchische kaartweergave (`Datacenter → Zaal → Serverruimtes/Cages`) met bezettingsstatus, actieve badge-tellers en klikbare cage-inspectie (`GET /api/server-rooms/:id/badges`).
- **Entry Point Scanner, geavanceerde log-filters & CSV Compliance Export:** live scanner-verificatie (JWT of fysieke `x-scanner-api-key`), server-side logfilters (`search`, `badge_code`, `granted`, `server_room_id`, `from`, `to`), paginatie en Excel-veilige UTF-8 CSV-export (met formula-injection beveiliging) op zowel toegangslogs als badgeowners.
- **Admin Audit Trail (`SUPERADMIN` & `SECURITY`):** append-only compliance-logboek (`audit_logs`) dat automatisch elke beheermutatie (aanmaken, wijzigen, verwijderen, badge-noodstop `REVOKE_BADGE`, verlenging `EXTEND_BADGE`, ruimtetoewijzing `ASSIGN_ROOMS` en profielupdates) vastlegt met uitvoerder, rol, tijdstip, server-side filters, paginatie en UTF-8 CSV-export.
- **Interactieve OpenAPI 3.0.3 API-documentatie (`/api/docs` & `/api/openapi.json`):** zelfstandige (100% offline werkende) Swagger/OpenAPI Explorer om alle endpoints live te testen met demo-login (JWT) of `x-scanner-api-key`, plus één-klik download van `openapi.json` voor directe import in Insomnia of Postman.
- **UX & toegankelijkheid:** Dark / Light mode toggle in de sidebar (indigo/rose/mint thema met `localStorage`-persistentie), automatische uitlog + melding bij verlopen JWT (`401`), eigen bevestigingsmodals & auto-dismissing toast-notificaties, en volledige `Escape`-toets & ARIA-ondersteuning op alle modals.

## Tech stack & projectstructuur

- **Backend (`api/`):** Node.js 22 LTS (ESM), Express 5, ingebouwde `node:sqlite` (WAL-mode + `PRAGMA foreign_keys = ON`), `bcryptjs` voor wachtwoordhashes en `jsonwebtoken` voor stateless JWT-authenticatie.
- **Frontend (`app/`):** Angular 22 (standalone components, geen NgModules), TypeScript, Angular Signals voor state management en native `fetch()` met `async/await` (geen RxJS in eigen applicatiecode).
- **Documentatie in code:** alle bronbestanden in `api/src/` en `app/src/app/` zijn voorzien van Nederlandstalige codecomments die verantwoordelijkheden, RBAC-/beveiligingsregels en datastromen toelichten.

```text
.
├── api/
│   ├── src/
│   │   ├── app.js                  # Express-pipeline: security headers, CORS, 100 KB limiet, pre-route SECURITY-guard
│   │   ├── server.js               # Startpunt van de HTTP-server (gescheiden van app.js voor tests)
│   │   ├── config/env.js           # .env-configuratie met fail-fast controle in productie
│   │   ├── db/                     # database.js (SQLite singleton), schema.sql (constraints/indexen), seed.js
│   │   ├── docs/                   # openapi.js (volledige OpenAPI 3.0.3 specificatie)
│   │   ├── middleware/             # auth.js (JWT, RBAC, timingSafeEqual API-key) & rate-limit.js (429)
│   │   ├── routes/                 # REST-routes per domein (auth, locations, companies, users, badgeowners, profile, scanners, audit, docs)
│   │   ├── utils/                  # badge.helpers.js & audit.helpers.js (validatie, status, audit-trail & CSV-escaping)
│   │   └── tests/api.test.js       # 12 end-to-end API-integratietests (node:test)
│   └── .env.example
├── app/
│   └── src/app/
│       ├── app.routes.ts           # Routes met functionele auth-, guest- en roleGuards
│       ├── core/                   # models.ts, guards/, services/ (Api, Auth, DatacenterApi, Theme, UiFeedback), utils/csv.util.ts
│       ├── layout/shell.component.ts # Zijbalk met rolgebaseerd menu, API Docs-link & Dark/Light mode schakelaar
│       └── pages/                  # login, dashboard, locations, companies, users, badgeowners, scanner, audit, profile
├── antwoorden.md                   # Uitgewerkte open theorievragen (REST, HTTP-statuscodes, CORS, JWT-opslag)
└── README.md
```

## Rollenmatrix (RBAC)

| Rol | Dashboard | Locaties & Plattegrond | Companies | Gebruikers | Badgeowners | Scanner / Logs | Audit Trail | Profiel |
|---|---|---|---|---|---|---|---|---|
| `SUPERADMIN` | Volledig | Volledig CRUD + Plattegrond | Volledig CRUD | Alle rollen | Volledig CRUD (alle bedrijven) | Scanner-simulator + Logs + CSV | Alleen-lezen + CSV | Eigen profiel bewerken |
| `NOC_ADMIN` | — | Alleen lezen (API voor toewijzing) | Alleen lezen (API) | Alleen `CLIENT`-beheer | Volledig CRUD (alle bedrijven) | — | — | Eigen profiel bewerken |
| `SECURITY` | — | — | — | — | Alleen-lezen + CSV | Alleen Logs + CSV (geen scans) | Alleen-lezen + CSV | Alleen-lezen |
| `CLIENT` | — | Plattegrond (eigen bedrijf) | Eigen bedrijf (API) | — | CRUD binnen eigen bedrijf | — | — | Eigen profiel bewerken |
| `BADGEOWNER` | — | — | — | — | — | — | — | Eigen profiel bewerken + eigen badge (read-only) |

## Benodigdheden

- Node.js 22 LTS (de backend gebruikt de ingebouwde `node:sqlite` module)
- npm

## Database seeden en applicatie starten

Voer de opdrachten vanuit de repository-root uit. De API en frontend draaien in
aparte terminals.

### 1. Backend installeren, seeden en starten

```powershell
cd api
npm install
npm run db:seed
npm run dev
```

De API is daarna beschikbaar op `http://localhost:3000`; de API-prefix is
`http://localhost:3000/api`.

> **Let op:** `npm run db:seed` reset de database en verwijdert bestaande
> applicatiegegevens voordat de voorbeelddata opnieuw wordt aangemaakt. Gebruik
> dit seed-commando niet op een database met gegevens die je wilt bewaren.

### 2. Frontend starten

Open een tweede terminal in de repository-root:

```powershell
cd app
npm install
npm start
```

Open vervolgens `http://localhost:4200`. De frontend verstuurt API-verzoeken
standaard naar `http://localhost:3000/api` via native `fetch()` met
`async/await` en gebruikt Angular Signals voor state management (geen RxJS in
de applicatiecode; `rxjs` staat uitsluitend in `app/package.json` omdat
`@angular/core`, `@angular/common`, `@angular/forms` en `@angular/router` dit
intern als peer dependency vereisen).

### Seed-loginaccounts

Alle onderstaande seed-accounts worden aangemaakt door `api/src/db/seed.js` en
gebruiken uitsluitend voor lokale ontwikkeling het wachtwoord `Password123!`.

| Rol | E-mailadres | Wachtwoord | Opmerking |
|---|---|---|---|
| Superadmin | `superadmin@datacenter.local` | `Password123!` | Volledige toegang (God mode) |
| NOC Admin | `noc@datacenter.local` | `Password123!` | Beheer van clients en badgeowners |
| Security | `security@datacenter.local` | `Password123!` | Strikt read-only (badgeowners & logs) |
| Client (CloudCore NV) | `client.cloudcore@datacenter.local` | `Password123!` | Beheer badgeowners van CloudCore NV |
| Client 2 (CloudCore NV) | `client2.cloudcore@datacenter.local` | `Password123!` | Tweede client-account voor CloudCore NV |
| Client (FinSecure BV) | `client.finsecure@datacenter.local` | `Password123!` | Beheer badgeowners van FinSecure BV |
| Badgeowner (Actief, langdurig) | `jan.devries@cloudcore.example` | `Password123!` | Badge `BDG-CC-1001` (enkel eigen profiel aanpassen) |

De seed bevat daarnaast extra testbadges voor de entry point scanner
(`BDG-CC-1002` tijdelijk actief en verloopt over 4 dagen voor de verloop-radar,
`BDG-CC-1003` tijdelijk verlopen, `BDG-FS-2001` actief en `BDG-FS-2002`
ingetrokken/`REVOKED`) plus 7 dagen aan voorbeeld-toegangslogs inclusief
verdachte weigeringspatronen voor het dashboard. Wijzig of gebruik de
ontwikkelwachtwoorden niet voor productie.

### Configuratie

De backend leest optioneel `api/.env`. Ondersteunde instellingen en
ontwikkeldefaults staan in `api/src/config/env.js`:

| Variabele | Ontwikkeldefault | Betekenis |
|---|---|---|
| `NODE_ENV` | `development` | Omgeving (`production` vereist sterke, eigen secrets) |
| `PORT` | `3000` | Backendpoort |
| `JWT_SECRET` | `dev-datacenter-badge-secret-key-2026` | Geheim voor JWT-tokens (min. 32 tekens in productie) |
| `JWT_EXPIRES_IN` | `8h` | Geldigheidsduur van JWT-tokens |
| `DB_PATH` | `./data/datacenter.sqlite` | Pad naar de SQLite-database, relatief aan `api/` |
| `CORS_ORIGIN` | `http://localhost:4200` | Toegestane frontend-origin |
| `SCANNER_API_KEY` | `dev-scanner-key-2026` | API-sleutel voor fysieke scannerverificatie (min. 16 tekens in productie) |
| `LOGIN_RATE_LIMIT_WINDOW_MS` | `900000` (15 min) | Tijdvenster voor login brute-force rate limiting |
| `LOGIN_RATE_LIMIT_MAX` | `10` | Max. mislukte inlogpogingen per IP + e-mail binnen het venster |

Bij `NODE_ENV=production` weigert de server automatisch op te starten (fail-fast)
als `JWT_SECRET` of `SCANNER_API_KEY` ontbreekt, te kort is of nog op een
ontwikkeldefault/placeholder staat. De rate limiter werkt in-memory voor lokale
SQLite-deployments; in een multi-instance productieomgeving kan deze eenvoudig
naar een gedeelde store zoals Redis worden verplaatst.

## API

Alle endpoints hieronder zijn relatief aan `http://localhost:3000/api`. JSON
request bodies gebruiken `Content-Type: application/json`. Beveiligde endpoints
vereisen `Authorization: Bearer <token>`, behalve scannerverificatie met een
geldige `x-scanner-api-key`.

`200` is de succesvolle status voor ophalen, bijwerken of verwijderen;
`201` betekent dat een resource is aangemaakt. De statuskolom vermeldt ook de
statuscodes die de route expliciet voor validatie, ontbrekende resources,
autorisatie of databaseconflicten teruggeeft. Beveiligde routes kunnen `401`
(niet ingelogd/ongeldig token) of `403` (onvoldoende rechten) teruggeven.
Onverwachte serverfouten worden door de centrale foutafhandeling als `500`
teruggestuurd. Een onbekende route of niet-ondersteunde methode geeft normaal
`404`. Voor overige API-mutaties (`POST`/`PUT`/`PATCH`/`DELETE`) krijgt een
ingelogde `SECURITY`-gebruiker `403`. De publieke login blijft beschikbaar;
scannerverificatie blijft beschikbaar voor een geldige apparaat-API-key.

### Health, OpenAPI Docs en authenticatie

| Methode en endpoint | Request body / parameters | Succes | Overige expliciete statussen |
|---|---|---:|---|
| `GET /health` | Geen | `200` | — |
| `GET /docs` | Geen (interactieve OpenAPI / Swagger Explorer in de browser; uitgeschakeld in productie) | `200` | `404` in productie |
| `GET /openapi.json` | Geen (OpenAPI 3.0.3 JSON voor Insomnia/Postman; uitgeschakeld in productie) | `200` | `404` in productie |
| `POST /auth/login` | `email`, `password` (beide verplicht) | `200` | `400` ontbrekende/ongeldige velden; `401` onjuiste inloggegevens; `403` gedeactiveerd account; `429` te veel inlogpogingen (rate limit) |
| `GET /auth/me` | Geen | `200` | `401` ongeldig/ontbrekend token; `403` gedeactiveerd account |

### Datacenters

Alle datacenter-routes zijn alleen beschikbaar voor `SUPERADMIN`.

| Methode en endpoint | Request body / parameters | Succes | Overige expliciete statussen |
|---|---|---:|---|
| `GET /datacenters` | Geen | `200` | — |
| `GET /datacenters/:id` | Padparameter `id` | `200` | `400` ongeldig ID; `404` niet gevonden |
| `POST /datacenters` | `name`, `code`, `city`, `country`, `address` (verplicht) | `201` | `400` ontbrekende velden; `409` unieke/databaseconflict |
| `PUT /datacenters/:id` | Optioneel: `name`, `code`, `city`, `country`, `address` | `200` | `400` ongeldig ID of lege/verplichte waarden; `404` niet gevonden; `409` conflict |
| `DELETE /datacenters/:id` | Padparameter `id`; geen body (verwijdert via `ON DELETE CASCADE` ook onderliggende zalen en serverruimtes) | `200` | `400` ongeldig ID; `404` niet gevonden |

### Hallen

Alle hal-routes zijn alleen beschikbaar voor `SUPERADMIN`.

| Methode en endpoint | Request body / parameters | Succes | Overige expliciete statussen |
|---|---|---:|---|
| `GET /halls` | Optionele queryparameter `datacenter_id` | `200` | `400` ongeldige `datacenter_id` |
| `GET /halls/:id` | Padparameter `id` | `200` | `400` ongeldig ID; `404` niet gevonden |
| `POST /halls` | `datacenter_id`, `name`, `code` (verplicht); `floor` (optioneel) | `201` | `400` ontbrekende/ongeldige velden; `404` datacenter niet gevonden; `409` conflict |
| `PUT /halls/:id` | Optioneel: `datacenter_id`, `name`, `code`, `floor` | `200` | `400` ongeldig ID of ongeldige velden; `404` hal/datacenter niet gevonden; `409` conflict |
| `DELETE /halls/:id` | Padparameter `id`; geen body (verwijdert via `ON DELETE CASCADE` ook onderliggende serverruimtes) | `200` | `400` ongeldig ID; `404` niet gevonden |

### Serverruimtes

`SUPERADMIN` mag serverruimtes beheren en lezen. `NOC_ADMIN` mag serverruimtes
alleen lezen (voor toewijzing aan badgeowners). `CLIENT` kan alleen
serverruimtes van het eigen bedrijf lezen.

| Methode en endpoint | Request body / parameters | Succes | Overige expliciete statussen |
|---|---|---:|---|
| `GET /server-rooms` | Optionele queryparameters `company_id`, `hall_id`, `datacenter_id` | `200` | `400` ongeldige filter |
| `GET /server-rooms/:id` | Padparameter `id` | `200` | `400` ongeldig ID; `403` client vraagt ruimte van ander bedrijf op; `404` niet gevonden |
| `GET /server-rooms/:id/badges` | Padparameter `id` | `200` | `400` ongeldig ID; `403` client vraagt ruimte van ander bedrijf op; `404` niet gevonden |
| `POST /server-rooms` | `hall_id`, `name`, `code` (verplicht); `company_id`, `description` (optioneel) | `201` | `400` ongeldige/ontbrekende velden; `404` hal/bedrijf niet gevonden; `409` conflict |
| `PUT /server-rooms/:id` | Optioneel: `hall_id`, `company_id`, `name`, `code`, `description` | `200` | `400` ongeldige velden; `404` ruimte/hal/bedrijf niet gevonden; `409` conflict |
| `DELETE /server-rooms/:id` | Padparameter `id`; geen body (verwijdert via `ON DELETE CASCADE` ook gekoppelde badge-toewijzingen) | `200` | `400` ongeldig ID; `404` niet gevonden |

POST, PUT en DELETE van serverruimtes zijn alleen beschikbaar voor
`SUPERADMIN`.

### Companies

| Methode en endpoint | Request body / parameters | Succes | Overige expliciete statussen |
|---|---|---:|---|
| `GET /companies` | Geen | `200` | `403` rol niet toegestaan |
| `GET /companies/:id` | Padparameter `id` | `200` | `400` ongeldig ID; `403` client vraagt ander bedrijf op; `404` niet gevonden |
| `POST /companies` | `name`, `contact_email` (verplicht); `phone`, `address` (optioneel) | `201` | `400` verplichte velden ontbreken; `403` rol niet toegestaan; `409` conflict |
| `PUT /companies/:id` | Optioneel: `name`, `contact_email`, `phone`, `address` | `200` | `400` ongeldig ID of lege verplichte waarden; `403` rol niet toegestaan; `404` niet gevonden; `409` conflict |
| `DELETE /companies/:id` | Padparameter `id`; geen body | `200` | `400` ongeldig ID; `403` rol niet toegestaan; `404` niet gevonden; `409` afhankelijke gegevens |

`SUPERADMIN` en `NOC_ADMIN` mogen de company-lijst ophalen. Een client mag
alleen de eigen company opvragen. Wijzigingen zijn alleen beschikbaar voor
`SUPERADMIN`.

### Gebruikers

| Methode en endpoint | Request body / parameters | Succes | Overige expliciete statussen |
|---|---|---:|---|
| `GET /users` | Optionele queryparameters `role`, `company_id` | `200` | `400` ongeldige filter; `403` NOC-admin vraagt niet-beheerde rol op |
| `GET /users/:id` | Padparameter `id` | `200` | `400` ongeldig ID; `403` NOC-admin vraagt niet-beheerde gebruiker op; `404` niet gevonden |
| `POST /users` | `email`, `password`, `role`, `first_name`, `last_name` (vereist); `phone`, `company_id`, `is_active` (optioneel) | `201` | `400` ongeldige/ontbrekende velden of rol; `403` onvoldoende rechten; `404` bedrijf niet gevonden; `409` conflict |
| `PUT /users/:id` | Optioneel: `email`, `password`, `role`, `first_name`, `last_name`, `phone`, `company_id`, `is_active` | `200` | `400` ongeldige velden; `403` onvoldoende rechten; `404` gebruiker/bedrijf niet gevonden; `409` conflict |
| `DELETE /users/:id` | Padparameter `id`; geen body | `200` | `400` ongeldig ID of eigen account; `403` onvoldoende rechten; `404` niet gevonden; `409` afhankelijke gegevens |

`SUPERADMIN` en `NOC_ADMIN` mogen gebruikers beheren. Een NOC-admin mag alleen
`CLIENT`-accounts aanmaken/wijzigen en `CLIENT`- en `BADGEOWNER`-accounts
beheren/verwijderen. Een badgeowner wordt aangemaakt via
`POST /badgeowners`.

### Badgeowners

| Methode en endpoint | Request body / parameters | Succes | Overige expliciete statussen |
|---|---|---:|---|
| `GET /badgeowners` | Optionele queryparameters `company_id`, `search`, `status` | `200` | `400` ongeldige `company_id`; `403` rol niet toegestaan |
| `GET /badgeowners/:id` | Padparameter `id` | `200` | `400` ongeldig ID; `403` client vraagt badgeowner van ander bedrijf op; `404` niet gevonden |
| `POST /badgeowners` | `email`, `password`, `first_name`, `last_name` (verplicht); `company_id` (verplicht voor `SUPERADMIN`/`NOC_ADMIN`, automatisch voor `CLIENT`); `valid_until` (verplicht bij `badge_type: "TEMPORARY"`); `phone`, `badge_code`, `badge_type`, `status`, `valid_from`, `server_room_ids` (optioneel) | `201` | `400` ongeldige/ontbrekende velden; `403` onvoldoende rechten/bedrijfsgrens; `404` bedrijf of serverruimte niet gevonden; `409` conflict |
| `PUT /badgeowners/:id` | Optioneel: `email`, `password`, `first_name`, `last_name`, `phone`, `company_id`, `is_active`, `badge_code`, `badge_type`, `status`, `valid_from`, `valid_until`, `server_room_ids` | `200` | `400` ongeldige velden; `403` onvoldoende rechten/bedrijfsgrens; `404` badgeowner, badge, bedrijf of serverruimte niet gevonden; `409` conflict |
| `PUT /badgeowners/:id/server-rooms` | `server_room_ids` (array met serverruimte-IDs) | `200` | `400` ongeldig ID/array; `403` onvoldoende rechten/bedrijfsgrens; `404` badgeowner, badge of serverruimte niet gevonden |
| `DELETE /badgeowners/:id` | Padparameter `id`; geen body | `200` | `400` ongeldig ID; `403` onvoldoende rechten/bedrijfsgrens; `404` niet gevonden; `409` afhankelijke gegevens |

Een client kan uitsluitend badgeowners binnen het eigen bedrijf beheren.
`SECURITY` heeft alleen leesrechten op badgeowners.

### Profiel

| Methode en endpoint | Request body / parameters | Succes | Overige expliciete statussen |
|---|---|---:|---|
| `GET /profile` | Geen | `200` | `401` ongeldig/ontbrekend token; `404` profiel niet gevonden |
| `PUT /profile` | Optioneel: `first_name`, `last_name`, `email`, `phone`; voor wachtwoordwijziging ook `current_password` en `new_password` | `200` | `400` ongeldige/ontbrekende velden of wachtwoord; `401` ongeldig/ontbrekend token; `403` verboden profielvelden of SECURITY-rol; `404` profiel niet gevonden; `409` conflict |

`SUPERADMIN`, `NOC_ADMIN`, `CLIENT` en `BADGEOWNER` kunnen hun eigen
persoonlijke profielgegevens wijzigen. `SECURITY` kan het profiel alleen lezen.

### Scanners

| Methode en endpoint | Request body / parameters | Succes | Overige expliciete statussen |
|---|---|---:|---|
| `POST /scanners/verify` | `badge_code` en één van `server_room_id` of `server_room_code` | `200` toegang verleend of geweigerd na badgecontrole | `400` ongeldige/ontbrekende invoer; `401` ontbrekende/ongeldige authenticatie; `403` rol niet toegestaan; `404` serverruimte niet gevonden; `429` te veel ongeldige scanner API-sleutels |
| `GET /scanners/logs` | Optionele queryparameters `limit` (max 200; default 50), `offset`, `granted`, `badge_code`, `server_room_id`, `search`, `from`, `to` | `200` | `400` ongeldige filter; `401` ongeldig/ontbrekend token; `403` rol niet toegestaan |
| `GET /scanners/logs/export` | Zelfde filterparameters als `GET /scanners/logs`; retourneert `text/csv` | `200` | `400` ongeldige filter; `401` ongeldig/ontbrekend token; `403` rol niet toegestaan |
| `GET /scanners/analytics` | Geen (geeft scan-totalen, 7-daagse trend, top weigeringsredenen, verdachte alerts, verloop-radar en bezetting) | `200` | `401` ongeldig/ontbrekend token; `403` rol niet toegestaan |

Scannerverificatie (`POST /scanners/verify`) accepteert een geldige `x-scanner-api-key` of een JWT van
`SUPERADMIN`. Een beslissing over toegang (ook geweigerd) wordt als `200`
teruggestuurd met onder andere `granted` en `code`; een niet-bestaande
serverruimte geeft `404`. De leesendpoints `GET /scanners/logs`,
`GET /scanners/logs/export` en `GET /scanners/analytics` zijn beschikbaar voor
`SUPERADMIN` en `SECURITY`.

### Admin Audit Trail

Uitsluitend leesbare (append-only) endpoints voor `SUPERADMIN` en `SECURITY` die
alle beheermutaties vastleggen (`CREATE`, `UPDATE`, `DELETE`, `REVOKE_BADGE`,
`EXTEND_BADGE`, `ASSIGN_ROOMS`, `UPDATE_PROFILE`).

| Methode en endpoint | Request body / parameters | Succes | Overige expliciete statussen |
|---|---|---:|---|
| `GET /audit-logs` | Optionele queryparameters `limit` (max 200; default 50), `offset`, `action`, `entity_type`, `actor_role`, `search`, `from`, `to` | `200` | `400` ongeldige filter; `401` ongeldig/ontbrekend token; `403` rol niet toegestaan |
| `GET /audit-logs/export` | Zelfde filterparameters als `GET /audit-logs`; retourneert `text/csv` | `200` | `400` ongeldige filter; `401` ongeldig/ontbrekend token; `403` rol niet toegestaan |

## Tests en build

De backend bevat **12 end-to-end integratietests** (`api/src/tests/api.test.js` via `node:test` tegen een geïsoleerde testdatabase); de frontend bevat **22 unit-tests** verdeeld over 7 testbestanden (`Vitest` + `happy-dom`).

```powershell
cd api
npm test
```

```powershell
cd app
npm test
npm run build
```

### Frontendontwikkeling

De Angular CLI is lokaal in `app/` geïnstalleerd. Genereer bijvoorbeeld een
component vanuit die map met:

```powershell
npx ng generate component component-name
```

Bekijk alle beschikbare generators met `npx ng generate --help`. De
productiebuild wordt opgeslagen in `app/dist/`. De Angular-unit-tests draaien
via `@angular/build:unit-test` (Vitest + `happy-dom`) en dekken onder andere
`AuthService`, `ApiService` (inclusief automatische 401-uitlog), `ThemeService`,
`UiFeedbackService`, `csv.util` en `BadgeownersComponent`. Zie voor algemene
Angular CLI-documentatie de [Angular CLI-handleiding](https://angular.dev/tools/cli).

## AI-logboek

### Gebruikte AI-tools

- GitHub Copilot via Copilot SDK in VS Code, gebruikt voor codebase-analyse,
  implementatievoorstellen en documentatie.
- Gemini, gebruikt voor het schrijven van de basisprompt.
- Antigravity, gebruikt voor het opsplitsen en uitwerken van kleinere prompts.

### Drie belangrijkste prompts

1. **Architectuur- en startprompt (basis van de fullstack-applicatie):** *"Je helpt mij met het bouwen van een fullstack-applicatie voor het beheer van toegangsbadges in een datacenter"* met expliciete eisen voor Node.js/Express + SQLite, Angular 22 zonder RxJS (wel native `fetch()` + `async/await` en Angular Signals), harde JWT/RBAC-beveiliging op de backend, de 5 rollen, bedrijfsregels, het entry point scanner-endpoint (`POST /api/scanners/verify`) en een gefaseerde opbouw.
2. **Strenge fullstack examen-auditprompt (tweemaal uitgevoerd):** *"Voer een volledige en strenge audit uit op mijn hele project (zowel backend, frontend als `README.md`) om te controleren of alles exact voldoet aan mijn examenopdracht en technische eisen. Pas nog niets aan, maar geef mij eerst een duidelijk overzicht met ✅/❌ en een geprioriteerde actielijst."* — gebruikt om kritieke fouten op te sporen en gericht op te lossen (te ruime `NOC_ADMIN`-rechten, 100% strikt read-only `SECURITY` met `403`, ontbrekende `README.md` en de `NOC_ADMIN` redirect-loop).
3. **Backend Security Hardening-prompt:** *"Voer backend security hardening door: rate limiting op `POST /api/auth/login` (`429`), security headers & 100 KB payload-limiet, `crypto.timingSafeEqual` voor `x-scanner-api-key`, centrale `SECURITY` read-only middleware vóór alle routes, en `valid_from` & `is_active` in het Badgeowner-formulier."* — gebruikt om de API op productieniveau te beveiligen en volledig af te dekken met geautomatiseerde tests.

### Eigen verbeteringen en aanpassingen op AI-code

1. **Strikte `403` read-only afhandeling voor `SECURITY` (`api/src/app.js`, `api/src/routes/profile.routes.js`, `api/src/routes/scanners.routes.js`):** De eerste AI-implementatie liet `SECURITY` nog `POST /api/scanners/verify` en `PUT /api/profile` uitvoeren en gaf `404` op `PATCH`-requests. Ik heb een centrale middleware in `api/src/app.js` toegevoegd die alle muterende HTTP-methoden (`POST`/`PUT`/`PATCH`/`DELETE`) voor `SECURITY` hard blokkeert met `403`, en regressietests in `api/src/tests/api.test.js` toegevoegd zodat dit bij latere wijzigingen gegarandeerd blijft werken.
2. **Aanscherpen van `NOC_ADMIN` rechten en oplossen van de login redirect-loop (`api/src/routes/locations.routes.js`, `app/src/app/app.routes.ts`, `app/src/app/core/services/auth.service.ts`):** Na het beperken van `/dashboard` tot `SUPERADMIN` stuurde de gegenereerde `getDefaultRoute()` een ingelogde `NOC_ADMIN` nog steeds naar `/dashboard`, wat een oneindige redirect-loop veroorzaakte. Ik heb de standaardroute voor `NOC_ADMIN` aangepast naar `/badgeowners` en verouderde UI-teksten in `login.component.ts` en `locations.component.ts` opgeschoond.
3. **Behoud van fysieke scanner-API-key naast strengere gebruikersrollen (`api/src/routes/scanners.routes.js`):** Bij het aanscherpen van de rollen op `POST /api/scanners/verify` heb ik bewust de aparte `x-scanner-api-key` authenticatie voor fysieke entry point scanners behouden, zodat deurscanners zonder gebruikersaccount blijven werken terwijl gebruikersrollen strikt beperkt blijven.
4. **Uitbreiding naar productieklare UX, analytics, plattegrond, compliance-export, security hardening & frontend unit-tests:** Op basis van code-review heb ik de applicatie verder uitgebreid met dashboard-analytics (pure SVG/CSS grafieken, verloop-radar, security alerts met 1-klik noodstop), een visuele datacenter-plattegrond met cage-inspectie, server-side logfilters met paginatie en formula-injection-veilige CSV-export, een indigo/rose/mint Dark/Light mode toggle, automatische `401`-uitlog met sessiemelding, eigen bevestigingsmodals met `Escape`/ARIA-ondersteuning en toast-notificaties, backend security hardening (login & scanner-key rate limiting zonder `X-Forwarded-For`-spoofing, security headers, 100 KB payload-limiet, HS256 JWT-pinning, `timingSafeEqual` API-key verificatie, pre-route `SECURITY`-guard en generieke 500-foutafhandeling), én een Vitest + `happy-dom` Angular unit-testsuite (22 frontend-tests naast 12 backend-integratietests).
