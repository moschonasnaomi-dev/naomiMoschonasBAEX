import app from './app.js';
import { env } from './config/env.js';
import { initializeDatabase } from './db/database.js';

initializeDatabase();

app.listen(env.port, () => {
  console.log(`Datacenter Badge API draait op http://localhost:${env.port}`);
});
