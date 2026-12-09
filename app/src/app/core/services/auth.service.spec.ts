import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthUser, UserRole } from '../models';
import { TOKEN_STORAGE_KEY } from './api.service';
import { AuthService } from './auth.service';

function makeUser(role: UserRole): AuthUser {
  return {
    id: 1,
    email: `${role.toLowerCase()}@datacenter.local`,
    role,
    first_name: 'Test',
    last_name: 'Gebruiker',
    phone: null,
    company_id: role === 'CLIENT' || role === 'BADGEOWNER' ? 1 : null,
    company_name: role === 'CLIENT' || role === 'BADGEOWNER' ? 'CloudCore NV' : null,
  };
}

describe('AuthService', () => {
  let service: AuthService;
  let routerMock: { url: string; navigate: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    localStorage.clear();
    routerMock = { url: '/dashboard', navigate: vi.fn().mockResolvedValue(true) };

    TestBed.configureTestingModule({
      providers: [{ provide: Router, useValue: routerMock }],
    });
    service = TestBed.inject(AuthService);
  });

  afterEach(() => {
    localStorage.clear();
  });

  it('bepaalt de juiste standaardroute per gebruikersrol (geen redirect-loop voor NOC_ADMIN)', () => {
    expect(service.getDefaultRoute()).toBe('/login');

    service.currentUser.set(makeUser('SUPERADMIN'));
    expect(service.getDefaultRoute()).toBe('/dashboard');

    service.currentUser.set(makeUser('NOC_ADMIN'));
    expect(service.getDefaultRoute()).toBe('/badgeowners');

    service.currentUser.set(makeUser('SECURITY'));
    expect(service.getDefaultRoute()).toBe('/badgeowners');

    service.currentUser.set(makeUser('CLIENT'));
    expect(service.getDefaultRoute()).toBe('/badgeowners');

    service.currentUser.set(makeUser('BADGEOWNER'));
    expect(service.getDefaultRoute()).toBe('/profile');
  });

  it('controleert rollen en berekent fullName correct', () => {
    service.currentUser.set(makeUser('SECURITY'));
    expect(service.isAuthenticated()).toBe(true);
    expect(service.fullName()).toBe('Test Gebruiker');
    expect(service.hasRole('SECURITY')).toBe(true);
    expect(service.hasRole('SUPERADMIN', 'NOC_ADMIN')).toBe(false);
  });

  it('logt automatisch uit bij verlopen JWT (handleUnauthorized) en stuurt éénmalig naar /login met melding', () => {
    localStorage.setItem(TOKEN_STORAGE_KEY, 'expired-token');
    service.currentUser.set(makeUser('SUPERADMIN'));

    // Simuleer twee parallelle 401-antwoorden
    service.handleUnauthorized('Sessie is verlopen. Log opnieuw in.');
    service.handleUnauthorized('Sessie is verlopen. Log opnieuw in.');

    expect(localStorage.getItem(TOKEN_STORAGE_KEY)).toBeNull();
    expect(service.currentUser()).toBeNull();
    expect(service.sessionExpiredMessage()).toBe('Sessie is verlopen. Log opnieuw in.');
    expect(routerMock.navigate).toHaveBeenCalledTimes(1);
    expect(routerMock.navigate).toHaveBeenCalledWith(['/login']);
  });

  it('wist sessionExpiredMessage bij handmatig uitloggen', () => {
    service.sessionExpiredMessage.set('Verlopen');
    service.currentUser.set(makeUser('CLIENT'));
    localStorage.setItem(TOKEN_STORAGE_KEY, 'tok');

    service.logout();

    expect(service.sessionExpiredMessage()).toBeNull();
    expect(service.currentUser()).toBeNull();
    expect(localStorage.getItem(TOKEN_STORAGE_KEY)).toBeNull();
    expect(routerMock.navigate).toHaveBeenCalledWith(['/login']);
  });
});
