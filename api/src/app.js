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

app.use(
  cors({
    origin: env.corsOrigin,
    credentials: true,
  })
);
app.use(express.json());

// Health check
app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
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

app.use('/api', (req, res, next) => {
  if (!MUTATING_METHODS.has(req.method) || !req.headers.authorization) {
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

// 404 handler
app.use((req, res) => {
  res.status(404).json({
    error: `Route niet gevonden: ${req.method} ${req.originalUrl}`,
  });
});

// Centrale foutafhandeling
app.use((err, _req, res, _next) => {
  const status = err.status || 500;
  if (status >= 500) {
    console.error('Onverwachte fout:', err);
  }
  res.status(status).json({
    error: err.message || 'Interne serverfout.',
  });
});

export default app;
