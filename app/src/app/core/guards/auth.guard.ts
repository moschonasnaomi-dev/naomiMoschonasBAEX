/**
 * Functionele Angular Router Guards (`CanActivateFn`) met `async/await` (geen RxJS).
 *
 * Elke guard wacht eerst op `await auth.initialize()` zodat bij een harde paginarefresh
 * (F5) eerst het opgeslagen JWT via `GET /api/auth/me` is geverifieerd voordat een
 * redirect-beslissing wordt genomen.
 */
import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { UserRole } from '../models';
import { AuthService } from '../services/auth.service';

/** Laat alleen ingelogde gebruikers door; verwijst anders naar `/login`. */
export const authGuard: CanActivateFn = async () => {
  const auth = inject(AuthService);
  const router = inject(Router);

  await auth.initialize();
  if (auth.isAuthenticated()) {
    return true;
  }

  return router.createUrlTree(['/login']);
};

/** Voorkomt dat een al ingelogde gebruiker op `/login` blijft hangen. */
export const guestGuard: CanActivateFn = async () => {
  const auth = inject(AuthService);
  const router = inject(Router);

  await auth.initialize();
  if (!auth.isAuthenticated()) {
    return true;
  }

  return router.createUrlTree([auth.getDefaultRoute()]);
};

/** Stuurt de lege root-route (`/`) direct door naar de standaardpagina voor de rol van de gebruiker. */
export const defaultRouteGuard: CanActivateFn = async () => {
  const auth = inject(AuthService);
  const router = inject(Router);

  await auth.initialize();
  if (!auth.isAuthenticated()) {
    return router.createUrlTree(['/login']);
  }

  return router.createUrlTree([auth.getDefaultRoute()]);
};

/**
 * Guard-factory voor rolgebaseerde routes.
 * Heeft de gebruiker niet één van de toegestane rollen, dan volgt een nette redirect
 * naar de eigen standaardroute (voorkomt redirect-loops omdat `getDefaultRoute()` altijd toegestaan is).
 */
export function roleGuard(...allowedRoles: UserRole[]): CanActivateFn {
  return async () => {
    const auth = inject(AuthService);
    const router = inject(Router);

    await auth.initialize();
    if (!auth.isAuthenticated()) {
      return router.createUrlTree(['/login']);
    }

    if (auth.hasRole(...allowedRoles)) {
      return true;
    }

    return router.createUrlTree([auth.getDefaultRoute()]);
  };
}
