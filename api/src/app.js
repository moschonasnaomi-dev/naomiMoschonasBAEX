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
import { authenticateToken, ROLES } from './middleware/auth.js';

const app = express();
const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

// Verberg framework-header
app.disable('x-powered-by');

// Standaard security headers
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'geolocation=(), microphone=(), camera=()');
  next();
});

app.use(
  cors({
    origin: env.corsOrigin,
    credentials: true,
  })
);
app.use(express.json({ limit: '100kb' }));

// Health check
app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
  });
});

// Centrale read-only guard vóór alle routes:
// blokkeert elke muterende HTTP-methode voor SECURITY met 403, ongeacht de route.
app.use('/api', (req, res, next) => {
  if (!MUTATING_METHODS.has(req.method)) {
    return next();
  }

  // Publieke login blijft altijd toegankelijk
  if (req.path === '/auth/login') {
    return next();
  }

  // Fysieke entry point scanners met API-key blijven buiten gebruikers-RBAC
  const scannerKey = req.headers['x-scanner-api-key'];
  if (
    req.path === '/scanners/verify' &&
    typeof scannerKey === 'string' &&
    scannerKey.trim() !== ''
  ) {
    return next();
  }

  if (!req.headers.authorization || !req.headers.authorization.startsWith('Bearer ')) {
    return next();
  }

  return authenticateToken(req, res, () => {
    if (req.user.role === ROLES.SECURITY) {
      return res.status(403).json({
        error: 'SECURITY heeft uitsluitend read-only toegang.',
      });
    }

    return next();
  });
});

// Routes
app.use('/api/auth', authRoutes);
app.use('/api/datacenters', datacentersRouter);
app.use('/api/halls', hallsRouter);
app.use('/api/server-rooms', serverRoomsRouter);
app.use('/api/companies', companiesRoutes);
app.use('/api/users', usersRoutes);
app.use('/api/badgeowners', badgeownersRoutes);
app.use('/api/profile', profileRoutes);
app.use('/api/scanners', scannersRoutes);

// 404 handler
app.use((req, res) => {
  res.status(404).json({
    error: `Route niet gevonden: ${req.method} ${req.originalUrl}`,
  });
});

// Centrale foutafhandeling
app.use((err, _req, res, _next) => {
  if (err?.type === 'entity.too.large' || err?.status === 413) {
    return res.status(413).json({
      error: 'Request payload is te groot (maximaal 100 KB).',
    });
  }

  const status = err.status || 500;
  if (status >= 500) {
    console.error('Onverwachte fout:', err);
  }
  return res.status(status).json({
    error: err.message || 'Interne serverfout.',
  });
});

export default app;
