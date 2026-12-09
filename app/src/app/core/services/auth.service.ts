import { Injectable, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { AuthUser, UserRole } from '../models';
import { ApiService, TOKEN_STORAGE_KEY } from './api.service';

@Injectable({
  providedIn: 'root',
})
export class AuthService {
  private readonly api = inject(ApiService);
  private readonly router = inject(Router);

  readonly currentUser = signal<AuthUser | null>(null);
  readonly initialized = signal(false);
  readonly sessionExpiredMessage = signal<string | null>(null);

  readonly isAuthenticated = computed(() => this.currentUser() !== null);
  readonly role = computed<UserRole | null>(() => this.currentUser()?.role ?? null);
  readonly fullName = computed(() => {
    const user = this.currentUser();
    return user ? `${user.first_name} ${user.last_name}` : '';
  });

  private initPromise: Promise<void> | null = null;

  constructor() {
    this.api.setUnauthorizedHandler((reason) => {
      this.handleUnauthorized(reason);
    });
  }

  async initialize(): Promise<void> {
    if (this.initialized()) {
      return;
    }
    if (this.initPromise) {
      return this.initPromise;
    }

    this.initPromise = (async () => {
      const storedToken = localStorage.getItem(TOKEN_STORAGE_KEY);
      if (!storedToken) {
        this.currentUser.set(null);
        this.initialized.set(true);
        return;
      }

      try {
        const res = await this.api.get<{ user: AuthUser }>('/auth/me');
        this.currentUser.set(res.user);
      } catch {
        localStorage.removeItem(TOKEN_STORAGE_KEY);
        this.currentUser.set(null);
      } finally {
        this.initialized.set(true);
      }
    })();

    return this.initPromise;
  }

  async login(email: string, password: string): Promise<AuthUser> {
    const res = await this.api.request<{ token: string; user: AuthUser }>('/auth/login', {
      method: 'POST',
      body: { email, password },
      skipAuth: true,
    });

    localStorage.setItem(TOKEN_STORAGE_KEY, res.token);
    this.sessionExpiredMessage.set(null);
    this.currentUser.set(res.user);
    this.initialized.set(true);
    return res.user;
  }

  async refreshCurrentUser(): Promise<void> {
    try {
      const res = await this.api.get<{ user: AuthUser }>('/auth/me');
      this.currentUser.set(res.user);
    } catch {
      if (this.isAuthenticated()) {
        this.logout();
      }
    }
  }

  clearSessionExpiredMessage(): void {
    this.sessionExpiredMessage.set(null);
  }

  handleUnauthorized(reason?: string): void {
    const hadSession =
      this.currentUser() !== null || localStorage.getItem(TOKEN_STORAGE_KEY) !== null;
    if (!hadSession) {
      return;
    }

    localStorage.removeItem(TOKEN_STORAGE_KEY);
    this.currentUser.set(null);
    this.initPromise = null;
    this.initialized.set(true);
    this.sessionExpiredMessage.set(
      reason?.trim() || 'Je sessie is verlopen. Log opnieuw in.'
    );

    if (this.router.url !== '/login') {
      void this.router.navigate(['/login']);
    }
  }

  logout(): void {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
    this.sessionExpiredMessage.set(null);
    this.currentUser.set(null);
    this.initPromise = null;
    this.initialized.set(true);
    void this.router.navigate(['/login']);
  }

  hasRole(...roles: UserRole[]): boolean {
    const currentRole = this.role();
    return currentRole !== null && roles.includes(currentRole);
  }

  getDefaultRoute(): string {
    switch (this.role()) {
      case 'SUPERADMIN':
        return '/dashboard';
      case 'NOC_ADMIN':
      case 'SECURITY':
      case 'CLIENT':
        return '/badgeowners';
      case 'BADGEOWNER':
        return '/profile';
      default:
        return '/login';
    }
  }
}
