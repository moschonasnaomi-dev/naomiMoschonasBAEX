import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const backendRoot = path.resolve(__dirname, '..', '..');

dotenv.config({ path: path.join(backendRoot, '.env') });

export const env = {
  port: Number(process.env.PORT) || 3000,
  jwtSecret: process.env.JWT_SECRET || 'dev-datacenter-badge-secret-key-2026',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '8h',
  dbPath: path.resolve(backendRoot, process.env.DB_PATH || './data/datacenter.sqlite'),
  corsOrigin: process.env.CORS_ORIGIN || 'http://localhost:4200',
  scannerApiKey: process.env.SCANNER_API_KEY || 'dev-scanner-key-2026',
};
