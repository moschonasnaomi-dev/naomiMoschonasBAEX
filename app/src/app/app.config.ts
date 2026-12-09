/**
 * Globale Angular applicatieconfiguratie (standalone bootstrap zonder NgModules).
 *
 * Merk op: er is bewust GEEN `provideHttpClient()` toegevoegd, omdat alle API-verzoeken
 * via native `fetch()` + `async/await` in `ApiService` lopen (zonder RxJS).
 */
import { ApplicationConfig, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideRouter } from '@angular/router';
import { routes } from './app.routes';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(routes)
  ]
};
