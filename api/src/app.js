/**
 * Centrale configuratie van de Express REST API.
 *
 * Volgorde van de middleware-pipeline (bewust gekozen):
 * 1. Security headers & verbergen van `X-Powered-By` (hardening tegen fingerprinting/clickjacking)
 * 2. CORS (staat alleen de geconfigureerde frontend-origin toe)
 * 3. JSON body parser met harde 100 KB limiet (bescherming tegen grote payload-aanvallen)
 * 4. Centrale `SECURITY` read-only guard vóór alle routes (garandeert 403 op elke mutatie)
 * 5. Domeinroutes (`/api/auth`, `/api/datacenters`, `/api/badgeowners`, `/api/scanners`, ...)
 * 6. 404-fallback en centrale foutafhandeling (geeft altijd consistente JSON terug)
 */
import express from 'express';
import cors from 'cors';
import { env } from './config/env.js';
import authRoutes from './routes/auth.routes.js';
import {
  datacentersRouter,
  hallsRouter,
  serverRoomsRouter,
} from './routes/locations.routes.js';
import companiesRoutes from './routes/companies.routes.js';
import usersRoutes from './routes/users.routes.js';
import badgeownersRoutes from './routes/badgeowners.routes.js';
import profileRoutes from './routes/profile.routes.js';
import scannersRoutes from './routes/scanners.routes.js';
import auditRoutes from './routes/audit.routes.js';
import docsRoutes from './routes/docs.routes.js';
import { authenticateToken, ROLES } from './middleware/auth.js';

const app = express();

// HTTP-methodes die gegevens op de server wijzigen (niet-safe volgens HTTP/REST)
const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

// Verberg de standaard Express-header zodat aanvallers minder snel zien welk framework draait
app.disable('x-powered-by');

// Standaard security headers op elke API-response:
// - nosniff: voorkomt dat browsers zelf een MIME-type gokken (MIME-sniffing)
// - DENY: voorkomt clickjacking via <iframe>
// - no-referrer: lekt geen URL-informatie via de Referer-header
// - Permissions-Policy: schakelt onnodige browser-API's uit
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'geolocation=(), microphone=(), camera=()');
  next();
});

// Cross-Origin Resource Sharing: staat de Angular-frontend (localhost:4200) toe om API-calls te doen
app.use(
  cors({
    origin: env.corsOrigin,
    credentials: true,
  })
);

// Beperk JSON-request bodies tot 100 KB om misbruik/DoS met enorme payloads te voorkomen (geeft 413)
app.use(express.json({ limit: '100kb' }));

// Eenvoudige publieke health check om te verifiëren of de API bereikbaar is
app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
  });
});

/**
 * Centrale read-only guard vóór alle routes (defense-in-depth):
 * Blokkeert elke muterende HTTP-methode (POST/PUT/PATCH/DELETE) voor rol SECURITY met 403,
 * nog voordat een route of 404-handler wordt bereikt. Zo kan SECURITY zelfs op nieuwe of
 * onbestaande mutatie-endpoints nooit iets wijzigen en krijgt altijd netjes 403 Forbidden.
 */
app.use('/api', (req, res, next) => {
  // Leesverzoeken (GET/HEAD/OPTIONS) worden niet tegengehouden
  if (!MUTATING_METHODS.has(req.method)) {
    return next();
  }

  // Publieke login blijft altijd toegankelijk (ook als er nog een oud token in de browser zit)
  if (req.path === '/auth/login') {
    return next();
  }

  // Fysieke entry point scanners authenticeren via x-scanner-api-key i.p.v. een gebruikers-JWT
  const scannerKey = req.headers['x-scanner-api-key'];
  if (
    req.path === '/scanners/verify' &&
    typeof scannerKey === 'string' &&
    scannerKey.trim() !== ''
  ) {
    return next();
  }

  // Zonder Bearer-token laten we de eigenlijke route zelf 401 Unauthorized afhandelen
  if (!req.headers.authorization || !req.headers.authorization.startsWith('Bearer ')) {
    return next();
  }

  // Verifieer het JWT-token en blokkeer direct als de ingelogde gebruiker de rol SECURITY heeft
  return authenticateToken(req, res, () => {
    if (req.user.role === ROLES.SECURITY) {
      return res.status(403).json({
        error: 'SECURITY heeft uitsluitend read-only toegang.',
      });
    }

    return next();
  });
});

// Koppeling van alle REST-resources onder de `/api`-prefix
app.use('/api/auth', authRoutes);
app.use('/api/datacenters', datacentersRouter);
app.use('/api/halls', hallsRouter);
app.use('/api/server-rooms', serverRoomsRouter);
app.use('/api/companies', companiesRoutes);
app.use('/api/users', usersRoutes);
app.use('/api/badgeowners', badgeownersRoutes);
app.use('/api/profile', profileRoutes);
app.use('/api/scanners', scannersRoutes);
// Append-only Admin Audit Trail (alleen GET / en GET /export voor SUPERADMIN & SECURITY)
app.use('/api/audit-logs', auditRoutes);
// Publieke OpenAPI 3.0.3-specificatie (/api/openapi.json) en interactieve docs (/api/docs)
app.use('/api', docsRoutes);

// 404-handler voor onbekende routes of niet-ondersteunde HTTP-methodes
app.use((req, res) => {
  res.status(404).json({
    error: `Route niet gevonden: ${req.method} ${req.originalUrl}`,
  });
});

// Centrale Express error-handler (4 parameters): vangt alle doorgestuurde fouten (`next(err)`) af
app.use((err, _req, res, _next) => {
  // Vertaal payload-limiet fouten van express.json() naar een duidelijke HTTP 413-melding
  if (err?.type === 'entity.too.large' || err?.status === 413) {
    return res.status(413).json({
      error: 'Request payload is te groot (maximaal 100 KB).',
    });
  }

  // Vertaal ongeldige JSON-syntax in de request body naar een nette Nederlandse 400-fout
  if (err?.type === 'entity.parse.failed' || (err instanceof SyntaxError && err?.status === 400)) {
    return res.status(400).json({
      error: 'Ongeldige JSON in de request body.',
    });
  }

  const status = err.status || 500;
  // Log echte serverfouten (5xx) intern, maar lek nooit technische foutdetails (SQL/paden) naar de client
  if (status >= 500) {
    console.error('Onverwachte fout:', err);
    return res.status(status).json({
      error: 'Interne serverfout.',
    });
  }
  return res.status(status).json({
    error: err.message || 'Ongeldig verzoek.',
  });
});

export default app;
