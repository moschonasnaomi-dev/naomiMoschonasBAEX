import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const backendRoot = path.resolve(__dirname, '..', '..');

dotenv.config({ path: path.join(backendRoot, '.env') });

const DEV_JWT_SECRET = 'dev-datacenter-badge-secret-key-2026';
const DEV_SCANNER_API_KEY = 'dev-scanner-key-2026';
const INSECURE_PLACEHOLDERS = new Set([
  DEV_JWT_SECRET,
  DEV_SCANNER_API_KEY,
  'change-this-to-a-strong-secret-in-production',
  'change-this-scanner-api-key',
]);

export function resolveEnv(rawEnv = process.env) {
  const nodeEnv = (rawEnv.NODE_ENV || 'development').trim().toLowerCase();
  const isProduction = nodeEnv === 'production';

  const jwtSecret = rawEnv.JWT_SECRET?.trim() || (isProduction ? '' : DEV_JWT_SECRET);
  const scannerApiKey =
    rawEnv.SCANNER_API_KEY?.trim() || (isProduction ? '' : DEV_SCANNER_API_KEY);

  if (isProduction) {
    if (!jwtSecret || INSECURE_PLACEHOLDERS.has(jwtSecret) || jwtSecret.length < 32) {
      throw new Error(
        'Onveilige configuratie: stel in productie een sterke JWT_SECRET in (minimaal 32 tekens, geen ontwikkeldefault).'
      );
    }
    if (!scannerApiKey || INSECURE_PLACEHOLDERS.has(scannerApiKey) || scannerApiKey.length < 16) {
      throw new Error(
        'Onveilige configuratie: stel in productie een sterke SCANNER_API_KEY in (minimaal 16 tekens, geen ontwikkeldefault).'
      );
    }
  }

  return {
    nodeEnv,
    isProduction,
    port: Number(rawEnv.PORT) || 3000,
    jwtSecret,
    jwtExpiresIn: rawEnv.JWT_EXPIRES_IN || '8h',
    dbPath: path.resolve(backendRoot, rawEnv.DB_PATH || './data/datacenter.sqlite'),
    corsOrigin: rawEnv.CORS_ORIGIN || 'http://localhost:4200',
    scannerApiKey,
    loginRateLimitWindowMs: Number(rawEnv.LOGIN_RATE_LIMIT_WINDOW_MS) || 15 * 60 * 1000,
    loginRateLimitMax: Number(rawEnv.LOGIN_RATE_LIMIT_MAX) || 10,
  };
}

export const env = resolveEnv();
