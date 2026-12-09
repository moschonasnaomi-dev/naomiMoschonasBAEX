/**
 * Volledige OpenAPI 3.0.3-specificatie voor de Datacenter Badge Systeem REST API.
 *
 * Wordt geserveerd via `GET /api/openapi.json` (direct importeerbaar in Insomnia, Postman of
 * Swagger Editor) en vormt de bron voor de interactieve explorer op `GET /api/docs`.
 */

/** Hulpfunctie om herhaalde JSON-content definities in OpenAPI compact te houden. */
const jsonContent = (schema, example) => ({
  'application/json': {
    schema,
    ...(example !== undefined ? { example } : {}),
  },
});

/** Standaard foutresponse die verwijst naar het gedeelde `ErrorResponse`-schema (`{ error }`). */
const errorResponse = (description) => ({
  description,
  content: jsonContent({ $ref: '#/components/schemas/ErrorResponse' }),
});

/** Herbruikbare path-parameterdefinitie voor positieve numerieke IDs (`/:id`). */
const idParam = (description = 'Numerieke resource-ID') => ({
  name: 'id',
  in: 'path',
  required: true,
  description,
  schema: { type: 'integer', minimum: 1, example: 1 },
});

// Standaard security-vereiste voor endpoints die uitsluitend een JWT Bearer-token accepteren
const bearerOnly = [{ bearerAuth: [] }];

/**
 * Genereert het volledige OpenAPI 3.0.3-document als JS-object.
 * `serverUrl` wordt dynamisch op basis van de inkomende request-host meegegeven zodat
 * de "Try it out"-knop op elke poort of omgeving werkt.
 */
export function buildOpenApiSpec(serverUrl = '/api') {
  return {
    openapi: '3.0.3',
    info: {
      title: 'Datacenter Badge Systeem API',
      version: '1.1.0',
      description:
        'REST API voor het beheren van datacenters, zalen, serverruimtes (cages), klantbedrijven, gebruikers, toegangsbadges, entry point scanners, toegangslogs en het Admin Audit Trail.\n\n' +
        '**Authenticatie:**\n' +
        '- Gebruik `POST /auth/login` om een JWT-token op te halen en stuur dit mee als `Authorization: Bearer <token>`.\n' +
        '- Fysieke entry point scanners authenticeren met de header `x-scanner-api-key` op `POST /scanners/verify`.\n' +
        '- De rol `SECURITY` is via een centrale pre-route middleware strikt read-only (`403` op elke mutatie).',
    },
    servers: [
      {
        url: serverUrl,
        description: 'Actieve Express API-server',
      },
    ],
    tags: [
      { name: 'Health & Docs', description: 'Statuscontrole en OpenAPI-specificatie' },
      { name: 'Auth', description: 'Inloggen en actieve gebruiker ophalen' },
      { name: 'Datacenters', description: 'Datacenterbeheer (SUPERADMIN)' },
      { name: 'Halls', description: 'Zalen binnen datacenters (SUPERADMIN)' },
      { name: 'Server Rooms', description: 'Serverruimtes / cages en badge-toegangsinspectie' },
      { name: 'Companies', description: 'Klantbedrijven (tenants)' },
      { name: 'Users', description: 'Gebruikersbeheer (SUPERADMIN & NOC_ADMIN)' },
      { name: 'Badgeowners', description: 'Badgeowners, fysieke badges en ruimtekoppelingen' },
      { name: 'Profile', description: 'Eigen profielbeheer (met mass-assignment bescherming)' },
      { name: 'Scanners', description: 'Entry point scannerverificatie, toegangslogs & analytics' },
      { name: 'Audit Logs', description: 'Admin Audit Trail van alle beheermutaties (read-only)' },
    ],
    components: {
      securitySchemes: {
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
          description: 'JWT-token verkregen via POST /api/auth/login',
        },
        scannerApiKey: {
          type: 'apiKey',
          in: 'header',
          name: 'x-scanner-api-key',
          description: 'Apparaat-API-sleutel voor fysieke entry point scanners (timingSafeEqual)',
        },
      },
      schemas: {
        ErrorResponse: {
          type: 'object',
          properties: {
            error: { type: 'string', example: 'Onvoldoende rechten.' },
          },
          required: ['error'],
        },
        LoginRequest: {
          type: 'object',
          required: ['email', 'password'],
          properties: {
            email: { type: 'string', format: 'email', example: 'superadmin@datacenter.local' },
            password: { type: 'string', example: 'Password123!' },
          },
        },
        AuthUser: {
          type: 'object',
          properties: {
            id: { type: 'integer', example: 1 },
            email: { type: 'string', example: 'superadmin@datacenter.local' },
            role: {
              type: 'string',
              enum: ['SUPERADMIN', 'NOC_ADMIN', 'SECURITY', 'CLIENT', 'BADGEOWNER'],
            },
            first_name: { type: 'string', example: 'Elena' },
            last_name: { type: 'string', example: 'Vos' },
            phone: { type: 'string', nullable: true, example: '+31 6 1000 0001' },
            company_id: { type: 'integer', nullable: true, example: null },
            company_name: { type: 'string', nullable: true, example: null },
          },
        },
        DatacenterInput: {
          type: 'object',
          required: ['name', 'code', 'city', 'country', 'address'],
          properties: {
            name: { type: 'string', example: 'Rotterdam West DC' },
            code: { type: 'string', example: 'DC-RTM-01' },
            city: { type: 'string', example: 'Rotterdam' },
            country: { type: 'string', example: 'Nederland' },
            address: { type: 'string', example: 'Havenlaan 42, Rotterdam' },
          },
        },
        HallInput: {
          type: 'object',
          required: ['datacenter_id', 'name', 'code'],
          properties: {
            datacenter_id: { type: 'integer', example: 1 },
            name: { type: 'string', example: 'Zaal C' },
            code: { type: 'string', example: 'AMS1-HC' },
            floor: { type: 'string', nullable: true, example: 'Verdieping 3' },
          },
        },
        ServerRoomInput: {
          type: 'object',
          required: ['hall_id', 'name', 'code'],
          properties: {
            hall_id: { type: 'integer', example: 1 },
            company_id: { type: 'integer', nullable: true, example: 1 },
            name: { type: 'string', example: 'CloudCore Edge Cage' },
            code: { type: 'string', example: 'AMS1-HA-SR09' },
            description: { type: 'string', nullable: true, example: 'Edge-routing racks' },
          },
        },
        CompanyInput: {
          type: 'object',
          required: ['name', 'contact_email'],
          properties: {
            name: { type: 'string', example: 'DataVault BV' },
            contact_email: { type: 'string', format: 'email', example: 'ops@datavault.example' },
            phone: { type: 'string', nullable: true, example: '+31 20 555 0909' },
            address: { type: 'string', nullable: true, example: 'Zuidas 10, Amsterdam' },
          },
        },
        UserInput: {
          type: 'object',
          required: ['email', 'password', 'role', 'first_name', 'last_name'],
          properties: {
            email: { type: 'string', format: 'email', example: 'nieuw.client@cloudcore.example' },
            password: { type: 'string', minLength: 6, example: 'Password123!' },
            role: {
              type: 'string',
              enum: ['SUPERADMIN', 'NOC_ADMIN', 'SECURITY', 'CLIENT'],
              example: 'CLIENT',
            },
            first_name: { type: 'string', example: 'Klara' },
            last_name: { type: 'string', example: 'Janssen' },
            phone: { type: 'string', nullable: true, example: '+31 6 4444 5555' },
            company_id: { type: 'integer', nullable: true, example: 1 },
            is_active: { type: 'boolean', example: true },
          },
        },
        BadgeOwnerInput: {
          type: 'object',
          required: ['email', 'password', 'first_name', 'last_name'],
          properties: {
            email: { type: 'string', format: 'email', example: 'monteur@cloudcore.example' },
            password: { type: 'string', minLength: 6, example: 'Password123!' },
            first_name: { type: 'string', example: 'Mila' },
            last_name: { type: 'string', example: 'Verhoeven' },
            phone: { type: 'string', nullable: true, example: '+31 6 5555 1234' },
            company_id: { type: 'integer', example: 1 },
            badge_code: { type: 'string', example: 'BDG-CC-3001' },
            badge_type: { type: 'string', enum: ['PERMANENT', 'TEMPORARY'], example: 'TEMPORARY' },
            status: { type: 'string', enum: ['ACTIVE', 'INACTIVE', 'REVOKED'], example: 'ACTIVE' },
            valid_from: { type: 'string', format: 'date-time' },
            valid_until: {
              type: 'string',
              format: 'date-time',
              nullable: true,
              example: '2027-01-15T18:00:00.000Z',
            },
            server_room_ids: {
              type: 'array',
              items: { type: 'integer' },
              example: [1],
            },
          },
        },
        ProfileUpdateInput: {
          type: 'object',
          properties: {
            first_name: { type: 'string', example: 'Jan' },
            last_name: { type: 'string', example: 'de Vries' },
            email: { type: 'string', format: 'email', example: 'jan.devries@cloudcore.example' },
            phone: { type: 'string', nullable: true, example: '+31 6 3000 0001' },
            current_password: { type: 'string', example: 'Password123!' },
            new_password: { type: 'string', minLength: 6, example: 'NieuwWachtwoord123!' },
          },
        },
        ScannerVerifyInput: {
          type: 'object',
          required: ['badge_code'],
          properties: {
            badge_code: { type: 'string', example: 'BDG-CC-1001' },
            server_room_code: { type: 'string', example: 'AMS1-HA-SR01' },
            server_room_id: { type: 'integer', example: 1 },
          },
        },
        AuditLogItem: {
          type: 'object',
          properties: {
            id: { type: 'integer', example: 1 },
            actor_id: { type: 'integer', nullable: true, example: 1 },
            actor_email: { type: 'string', example: 'superadmin@datacenter.local' },
            actor_role: { type: 'string', example: 'SUPERADMIN' },
            actor_name: { type: 'string', nullable: true, example: 'Elena Vos' },
            action: {
              type: 'string',
              enum: [
                'CREATE',
                'UPDATE',
                'DELETE',
                'REVOKE_BADGE',
                'EXTEND_BADGE',
                'ASSIGN_ROOMS',
                'UPDATE_PROFILE',
              ],
            },
            entity_type: {
              type: 'string',
              enum: [
                'BADGEOWNER',
                'USER',
                'COMPANY',
                'DATACENTER',
                'HALL',
                'SERVER_ROOM',
                'PROFILE',
              ],
            },
            entity_id: { type: 'integer', nullable: true, example: 11 },
            entity_label: { type: 'string', nullable: true, example: 'BDG-FS-2002' },
            summary: { type: 'string', example: 'Badge BDG-FS-2002 ingetrokken (REVOKED).' },
            metadata: { type: 'object', nullable: true },
            created_at: { type: 'string', format: 'date-time' },
          },
        },
      },
    },
    paths: {
      '/health': {
        get: {
          tags: ['Health & Docs'],
          summary: 'API health check',
          description: 'Publieke statuscontrole om te verifiëren of de API bereikbaar is.',
          responses: {
            200: {
              description: 'API is actief',
              content: jsonContent({
                type: 'object',
                properties: {
                  status: { type: 'string', example: 'ok' },
                  timestamp: { type: 'string', format: 'date-time' },
                },
              }),
            },
          },
        },
      },
      '/openapi.json': {
        get: {
          tags: ['Health & Docs'],
          summary: 'Download OpenAPI 3.0.3 JSON-specificatie',
          description: 'Direct importeerbaar in Insomnia, Postman of Swagger Editor.',
          responses: {
            200: { description: 'OpenAPI 3.0.3 JSON-document' },
          },
        },
      },
      '/auth/login': {
        post: {
          tags: ['Auth'],
          summary: 'Inloggen en JWT-token ophalen',
          description: 'Beveiligd met brute-force rate limiting (429 na 10 mislukte pogingen per IP + e-mail).',
          requestBody: {
            required: true,
            content: jsonContent({ $ref: '#/components/schemas/LoginRequest' }),
          },
          responses: {
            200: { description: 'Ingelogd, retourneert JWT token en gebruikersprofiel' },
            400: errorResponse('Ontbrekende of ongeldige velden'),
            401: errorResponse('Onjuiste inloggegevens'),
            403: errorResponse('Account is gedeactiveerd'),
            429: errorResponse('Te veel mislukte inlogpogingen (rate limit)'),
          },
        },
      },
      '/auth/me': {
        get: {
          tags: ['Auth'],
          summary: 'Huidige ingelogde gebruiker ophalen',
          security: bearerOnly,
          responses: {
            200: { description: 'Actueel gebruikersprofiel uit database' },
            401: errorResponse('Ontbrekend of ongeldig JWT-token'),
            403: errorResponse('Account is gedeactiveerd'),
          },
        },
      },
      '/datacenters': {
        get: {
          tags: ['Datacenters'],
          summary: 'Alle datacenters ophalen (SUPERADMIN)',
          security: bearerOnly,
          responses: { 200: { description: 'Lijst met datacenters' }, 403: errorResponse('Geen toegang') },
        },
        post: {
          tags: ['Datacenters'],
          summary: 'Nieuw datacenter aanmaken (SUPERADMIN)',
          security: bearerOnly,
          requestBody: {
            required: true,
            content: jsonContent({ $ref: '#/components/schemas/DatacenterInput' }),
          },
          responses: {
            201: { description: 'Datacenter aangemaakt' },
            400: errorResponse('Validatiefout'),
            409: errorResponse('Naam of code bestaat al'),
          },
        },
      },
      '/datacenters/{id}': {
        get: {
          tags: ['Datacenters'],
          summary: 'Datacenter-details inclusief zalen (SUPERADMIN)',
          security: bearerOnly,
          parameters: [idParam('Datacenter-ID')],
          responses: { 200: { description: 'Datacenter gevonden' }, 404: errorResponse('Niet gevonden') },
        },
        put: {
          tags: ['Datacenters'],
          summary: 'Datacenter bijwerken (SUPERADMIN)',
          security: bearerOnly,
          parameters: [idParam('Datacenter-ID')],
          requestBody: {
            required: true,
            content: jsonContent({ $ref: '#/components/schemas/DatacenterInput' }),
          },
          responses: { 200: { description: 'Datacenter bijgewerkt' }, 404: errorResponse('Niet gevonden') },
        },
        delete: {
          tags: ['Datacenters'],
          summary: 'Datacenter verwijderen (SUPERADMIN)',
          security: bearerOnly,
          parameters: [idParam('Datacenter-ID')],
          responses: { 200: { description: 'Datacenter verwijderd' }, 404: errorResponse('Niet gevonden') },
        },
      },
      '/halls': {
        get: {
          tags: ['Halls'],
          summary: 'Alle zalen ophalen (SUPERADMIN)',
          security: bearerOnly,
          parameters: [
            { name: 'datacenter_id', in: 'query', schema: { type: 'integer' }, description: 'Filter op datacenter-ID' },
          ],
          responses: { 200: { description: 'Lijst met zalen' } },
        },
        post: {
          tags: ['Halls'],
          summary: 'Nieuwe zaal aanmaken (SUPERADMIN)',
          security: bearerOnly,
          requestBody: { required: true, content: jsonContent({ $ref: '#/components/schemas/HallInput' }) },
          responses: { 201: { description: 'Zaal aangemaakt' }, 404: errorResponse('Datacenter niet gevonden') },
        },
      },
      '/halls/{id}': {
        get: {
          tags: ['Halls'],
          summary: 'Zaal-details inclusief serverruimtes (SUPERADMIN)',
          security: bearerOnly,
          parameters: [idParam('Zaal-ID')],
          responses: { 200: { description: 'Zaal gevonden' }, 404: errorResponse('Niet gevonden') },
        },
        put: {
          tags: ['Halls'],
          summary: 'Zaal bijwerken (SUPERADMIN)',
          security: bearerOnly,
          parameters: [idParam('Zaal-ID')],
          requestBody: { required: true, content: jsonContent({ $ref: '#/components/schemas/HallInput' }) },
          responses: { 200: { description: 'Zaal bijgewerkt' } },
        },
        delete: {
          tags: ['Halls'],
          summary: 'Zaal verwijderen (SUPERADMIN)',
          security: bearerOnly,
          parameters: [idParam('Zaal-ID')],
          responses: { 200: { description: 'Zaal verwijderd' } },
        },
      },
      '/server-rooms': {
        get: {
          tags: ['Server Rooms'],
          summary: 'Serverruimtes ophalen (SUPERADMIN, NOC_ADMIN, CLIENT)',
          description: 'CLIENT ontvangt uitsluitend serverruimtes van het eigen bedrijf.',
          security: bearerOnly,
          parameters: [
            { name: 'company_id', in: 'query', schema: { type: 'integer' } },
            { name: 'hall_id', in: 'query', schema: { type: 'integer' } },
            { name: 'datacenter_id', in: 'query', schema: { type: 'integer' } },
          ],
          responses: { 200: { description: 'Lijst met serverruimtes inclusief badge-tellers' } },
        },
        post: {
          tags: ['Server Rooms'],
          summary: 'Serverruimte aanmaken (SUPERADMIN)',
          security: bearerOnly,
          requestBody: { required: true, content: jsonContent({ $ref: '#/components/schemas/ServerRoomInput' }) },
          responses: { 201: { description: 'Serverruimte aangemaakt' } },
        },
      },
      '/server-rooms/{id}': {
        get: {
          tags: ['Server Rooms'],
          summary: 'Serverruimte-details (SUPERADMIN, NOC_ADMIN, CLIENT)',
          security: bearerOnly,
          parameters: [idParam('Serverruimte-ID')],
          responses: { 200: { description: 'Serverruimte gevonden' }, 403: errorResponse('Ander bedrijf') },
        },
        put: {
          tags: ['Server Rooms'],
          summary: 'Serverruimte bijwerken (SUPERADMIN)',
          security: bearerOnly,
          parameters: [idParam('Serverruimte-ID')],
          requestBody: { required: true, content: jsonContent({ $ref: '#/components/schemas/ServerRoomInput' }) },
          responses: { 200: { description: 'Serverruimte bijgewerkt' } },
        },
        delete: {
          tags: ['Server Rooms'],
          summary: 'Serverruimte verwijderen (SUPERADMIN)',
          security: bearerOnly,
          parameters: [idParam('Serverruimte-ID')],
          responses: { 200: { description: 'Serverruimte verwijderd' } },
        },
      },
      '/server-rooms/{id}/badges': {
        get: {
          tags: ['Server Rooms'],
          summary: 'Gekoppelde badges voor één serverruimte (cage-inspectie)',
          security: bearerOnly,
          parameters: [idParam('Serverruimte-ID')],
          responses: { 200: { description: 'Overzicht van badges met toegang tot deze cage' } },
        },
      },
      '/companies': {
        get: {
          tags: ['Companies'],
          summary: 'Alle klantbedrijven ophalen (SUPERADMIN, NOC_ADMIN)',
          security: bearerOnly,
          responses: { 200: { description: 'Lijst met bedrijven' } },
        },
        post: {
          tags: ['Companies'],
          summary: 'Nieuw klantbedrijf aanmaken (SUPERADMIN)',
          security: bearerOnly,
          requestBody: { required: true, content: jsonContent({ $ref: '#/components/schemas/CompanyInput' }) },
          responses: { 201: { description: 'Bedrijf aangemaakt' } },
        },
      },
      '/companies/{id}': {
        get: {
          tags: ['Companies'],
          summary: 'Bedrijfsdetails (SUPERADMIN, NOC_ADMIN, eigen CLIENT)',
          security: bearerOnly,
          parameters: [idParam('Company-ID')],
          responses: { 200: { description: 'Bedrijfsdetails inclusief serverruimtes' } },
        },
        put: {
          tags: ['Companies'],
          summary: 'Bedrijf bijwerken (SUPERADMIN)',
          security: bearerOnly,
          parameters: [idParam('Company-ID')],
          requestBody: { required: true, content: jsonContent({ $ref: '#/components/schemas/CompanyInput' }) },
          responses: { 200: { description: 'Bedrijf bijgewerkt' } },
        },
        delete: {
          tags: ['Companies'],
          summary: 'Bedrijf verwijderen (SUPERADMIN)',
          security: bearerOnly,
          parameters: [idParam('Company-ID')],
          responses: { 200: { description: 'Bedrijf verwijderd' }, 409: errorResponse('Afhankelijke gebruikers') },
        },
      },
      '/users': {
        get: {
          tags: ['Users'],
          summary: 'Gebruikers ophalen (SUPERADMIN: alle rollen; NOC_ADMIN: CLIENT & BADGEOWNER)',
          security: bearerOnly,
          parameters: [
            { name: 'role', in: 'query', schema: { type: 'string' } },
            { name: 'company_id', in: 'query', schema: { type: 'integer' } },
          ],
          responses: { 200: { description: 'Lijst met gebruikers' } },
        },
        post: {
          tags: ['Users'],
          summary: 'Gebruiker aanmaken (SUPERADMIN: alle niet-badgeowner rollen; NOC_ADMIN: alleen CLIENT)',
          security: bearerOnly,
          requestBody: { required: true, content: jsonContent({ $ref: '#/components/schemas/UserInput' }) },
          responses: { 201: { description: 'Gebruiker aangemaakt' } },
        },
      },
      '/users/{id}': {
        get: {
          tags: ['Users'],
          summary: 'Gebruikersdetails ophalen',
          security: bearerOnly,
          parameters: [idParam('Gebruikers-ID')],
          responses: { 200: { description: 'Gebruiker gevonden' } },
        },
        put: {
          tags: ['Users'],
          summary: 'Gebruiker bijwerken',
          security: bearerOnly,
          parameters: [idParam('Gebruikers-ID')],
          requestBody: { required: true, content: jsonContent({ $ref: '#/components/schemas/UserInput' }) },
          responses: { 200: { description: 'Gebruiker bijgewerkt' } },
        },
        delete: {
          tags: ['Users'],
          summary: 'Gebruiker verwijderen',
          security: bearerOnly,
          parameters: [idParam('Gebruikers-ID')],
          responses: { 200: { description: 'Gebruiker verwijderd' } },
        },
      },
      '/badgeowners': {
        get: {
          tags: ['Badgeowners'],
          summary: 'Badgeowners ophalen (SUPERADMIN, NOC_ADMIN, SECURITY, eigen CLIENT)',
          security: bearerOnly,
          parameters: [
            { name: 'company_id', in: 'query', schema: { type: 'integer' } },
            { name: 'search', in: 'query', schema: { type: 'string' } },
            { name: 'status', in: 'query', schema: { type: 'string', enum: ['ACTIVE', 'INACTIVE', 'REVOKED', 'EXPIRED', 'PENDING'] } },
          ],
          responses: { 200: { description: 'Lijst met badgeowners inclusief badge en serverruimtes' } },
        },
        post: {
          tags: ['Badgeowners'],
          summary: 'Nieuwe badgeowner + badge aanmaken (SUPERADMIN, NOC_ADMIN, CLIENT)',
          security: bearerOnly,
          requestBody: { required: true, content: jsonContent({ $ref: '#/components/schemas/BadgeOwnerInput' }) },
          responses: { 201: { description: 'Badgeowner en badge atomisch aangemaakt' } },
        },
      },
      '/badgeowners/{id}': {
        get: {
          tags: ['Badgeowners'],
          summary: 'Badgeowner-details ophalen',
          security: bearerOnly,
          parameters: [idParam('Badgeowner-ID')],
          responses: { 200: { description: 'Badgeowner gevonden' } },
        },
        put: {
          tags: ['Badgeowners'],
          summary: 'Badgeowner / badge bijwerken (ook intrekken & verlengen)',
          security: bearerOnly,
          parameters: [idParam('Badgeowner-ID')],
          requestBody: { required: true, content: jsonContent({ $ref: '#/components/schemas/BadgeOwnerInput' }) },
          responses: { 200: { description: 'Badgeowner bijgewerkt' } },
        },
        delete: {
          tags: ['Badgeowners'],
          summary: 'Badgeowner en badge verwijderen',
          security: bearerOnly,
          parameters: [idParam('Badgeowner-ID')],
          responses: { 200: { description: 'Badgeowner verwijderd' } },
        },
      },
      '/badgeowners/{id}/server-rooms': {
        put: {
          tags: ['Badgeowners'],
          summary: 'Serverruimtes toewijzen aan een badgeowner',
          security: bearerOnly,
          parameters: [idParam('Badgeowner-ID')],
          requestBody: {
            required: true,
            content: jsonContent({
              type: 'object',
              required: ['server_room_ids'],
              properties: {
                server_room_ids: { type: 'array', items: { type: 'integer' }, example: [1, 3] },
              },
            }),
          },
          responses: { 200: { description: 'Toewijzingen bijgewerkt' }, 403: errorResponse('Ruimte van ander bedrijf') },
        },
      },
      '/profile': {
        get: {
          tags: ['Profile'],
          summary: 'Eigen profiel ophalen (alle ingelogde rollen)',
          security: bearerOnly,
          responses: { 200: { description: 'Eigen profiel (inclusief badge voor BADGEOWNER)' } },
        },
        put: {
          tags: ['Profile'],
          summary: 'Eigen persoonlijke gegevens aanpassen (behalve read-only SECURITY)',
          security: bearerOnly,
          requestBody: { required: true, content: jsonContent({ $ref: '#/components/schemas/ProfileUpdateInput' }) },
          responses: {
            200: { description: 'Profiel bijgewerkt' },
            403: errorResponse('SECURITY read-only of poging tot wijzigen verboden velden'),
          },
        },
      },
      '/scanners/verify': {
        post: {
          tags: ['Scanners'],
          summary: 'Entry point scannerverificatie (x-scanner-api-key OF SUPERADMIN JWT)',
          description:
            'Controleert 6 opeenvolgende toegangsregels (fail-closed) en logt elke poging in `access_logs`.',
          security: [{ scannerApiKey: [] }, { bearerAuth: [] }],
          requestBody: { required: true, content: jsonContent({ $ref: '#/components/schemas/ScannerVerifyInput' }) },
          responses: {
            200: { description: 'Toegangsbeslissing (granted: true/false met code en reason)' },
            400: errorResponse('Ontbrekende badge_code of serverruimte'),
            401: errorResponse('Ongeldige API-sleutel of JWT'),
            404: errorResponse('Serverruimte niet gevonden'),
          },
        },
      },
      '/scanners/logs': {
        get: {
          tags: ['Scanners'],
          summary: 'Toegangslogs filteren en pagineren (SUPERADMIN, SECURITY)',
          security: bearerOnly,
          parameters: [
            { name: 'limit', in: 'query', schema: { type: 'integer', default: 50, maximum: 200 } },
            { name: 'offset', in: 'query', schema: { type: 'integer', default: 0 } },
            { name: 'granted', in: 'query', schema: { type: 'string', enum: ['true', 'false'] } },
            { name: 'badge_code', in: 'query', schema: { type: 'string' } },
            { name: 'server_room_id', in: 'query', schema: { type: 'integer' } },
            { name: 'search', in: 'query', schema: { type: 'string' } },
            { name: 'from', in: 'query', schema: { type: 'string', format: 'date' } },
            { name: 'to', in: 'query', schema: { type: 'string', format: 'date' } },
          ],
          responses: { 200: { description: 'Gepagineerde lijst met toegangslogs' } },
        },
      },
      '/scanners/logs/export': {
        get: {
          tags: ['Scanners'],
          summary: 'CSV compliance-export van gefilterde toegangslogs (SUPERADMIN, SECURITY)',
          security: bearerOnly,
          parameters: [
            { name: 'granted', in: 'query', schema: { type: 'string', enum: ['true', 'false'] } },
            { name: 'badge_code', in: 'query', schema: { type: 'string' } },
            { name: 'server_room_id', in: 'query', schema: { type: 'integer' } },
            { name: 'search', in: 'query', schema: { type: 'string' } },
            { name: 'from', in: 'query', schema: { type: 'string', format: 'date' } },
            { name: 'to', in: 'query', schema: { type: 'string', format: 'date' } },
          ],
          responses: { 200: { description: 'UTF-8 CSV-bestand (met BOM en formula-beveiliging)' } },
        },
      },
      '/scanners/analytics': {
        get: {
          tags: ['Scanners'],
          summary: 'Dashboard-analytics, verloop-radar & security alerts (SUPERADMIN, SECURITY)',
          security: bearerOnly,
          responses: { 200: { description: 'Geaggregeerde scan- en bezettingsstatistieken' } },
        },
      },
      '/audit-logs': {
        get: {
          tags: ['Audit Logs'],
          summary: 'Admin Audit Trail opvragen met filters en paginatie (SUPERADMIN, SECURITY)',
          description:
            'Uitsluitend leesbaar (append-only) overzicht van wie welke beheermutatie heeft uitgevoerd.',
          security: bearerOnly,
          parameters: [
            { name: 'limit', in: 'query', schema: { type: 'integer', default: 50, maximum: 200 } },
            { name: 'offset', in: 'query', schema: { type: 'integer', default: 0 } },
            {
              name: 'action',
              in: 'query',
              schema: {
                type: 'string',
                enum: [
                  'CREATE',
                  'UPDATE',
                  'DELETE',
                  'REVOKE_BADGE',
                  'EXTEND_BADGE',
                  'ASSIGN_ROOMS',
                  'UPDATE_PROFILE',
                ],
              },
            },
            {
              name: 'entity_type',
              in: 'query',
              schema: {
                type: 'string',
                enum: [
                  'BADGEOWNER',
                  'USER',
                  'COMPANY',
                  'DATACENTER',
                  'HALL',
                  'SERVER_ROOM',
                  'PROFILE',
                ],
              },
            },
            {
              name: 'actor_role',
              in: 'query',
              schema: {
                type: 'string',
                enum: ['SUPERADMIN', 'NOC_ADMIN', 'SECURITY', 'CLIENT', 'BADGEOWNER', 'SYSTEM'],
              },
            },
            { name: 'search', in: 'query', schema: { type: 'string' } },
            { name: 'from', in: 'query', schema: { type: 'string', format: 'date' } },
            { name: 'to', in: 'query', schema: { type: 'string', format: 'date' } },
          ],
          responses: {
            200: {
              description: 'Gepagineerde lijst met audit-events',
              content: jsonContent({
                type: 'object',
                properties: {
                  logs: { type: 'array', items: { $ref: '#/components/schemas/AuditLogItem' } },
                  total: { type: 'integer' },
                  limit: { type: 'integer' },
                  offset: { type: 'integer' },
                },
              }),
            },
            400: errorResponse('Ongeldige filterparameter'),
            401: errorResponse('Niet geauthenticeerd'),
            403: errorResponse('Alleen toegankelijk voor SUPERADMIN en SECURITY'),
          },
        },
      },
      '/audit-logs/export': {
        get: {
          tags: ['Audit Logs'],
          summary: 'CSV compliance-export van het Admin Audit Trail (SUPERADMIN, SECURITY)',
          security: bearerOnly,
          parameters: [
            { name: 'action', in: 'query', schema: { type: 'string' } },
            { name: 'entity_type', in: 'query', schema: { type: 'string' } },
            { name: 'actor_role', in: 'query', schema: { type: 'string' } },
            { name: 'search', in: 'query', schema: { type: 'string' } },
            { name: 'from', in: 'query', schema: { type: 'string', format: 'date' } },
            { name: 'to', in: 'query', schema: { type: 'string', format: 'date' } },
          ],
          responses: { 200: { description: 'UTF-8 CSV-bestand met audit-trail' } },
        },
      },
    },
  };
}
