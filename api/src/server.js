/**
 * Startpunt (entry point) van de Express-server.
 *
 * Waarom gescheiden van `app.js`?
 * Door `app` los te exporteren van `app.listen(...)` kunnen integratietests
 * de Express-applicatie direct inladen en op een tijdelijke poort (`listen(0)`)
 * starten zonder dat het normale startscript direct poort 3000 blokkeert.
 */
import app from './app.js';
import { env } from './config/env.js';
import { initializeDatabase } from './db/database.js';

// Zorg dat de SQLite-database en alle tabellen/indexen bestaan vóór het eerste request
initializeDatabase();

app.listen(env.port, () => {
  console.log(`Datacenter Badge API draait op http://localhost:${env.port}`);
});
