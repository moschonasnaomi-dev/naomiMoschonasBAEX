/**
 * Inlogpagina (`/login`).
 *
 * - Stuurt e-mail + wachtwoord naar `AuthService.login()` (dat `POST /api/auth/login` aanroept)
 *   en navigeert daarna naar de rolgebaseerde standaardroute (`auth.getDefaultRoute()`).
 * - Toont een sessiemelding als de gebruiker automatisch is uitgelogd na een verlopen JWT (401).
 * - Bevat snelkeuze-knoppen voor de seed-testaccounts om tijdens een demo/verdediging
 *   snel tussen alle 5 RBAC-rollen te kunnen wisselen.
 */
import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { ApiError } from '../../core/services/api.service';
import { AuthService } from '../../core/services/auth.service';
import { ThemeService } from '../../core/services/theme.service';

interface DemoAccount {
  label: string;
  email: string;
  note: string;
}

@Component({
  selector: 'app-login',
  imports: [FormsModule],
  template: `
    <div class="login-page">
      <button
        type="button"
        class="login-theme-btn"
        (click)="theme.toggle()"
        [attr.aria-pressed]="theme.isDark()"
      >
        {{ theme.isDark() ? '☾ Dark mode' : '☀ Light mode' }}
      </button>
      <div class="login-card">
        <div class="login-header">
          <div class="logo-box">DC</div>
          <h1>Datacenter Badge Beheer</h1>
          <p class="muted">Log in met je account om toegang en badges te beheren.</p>
        </div>

        @if (auth.sessionExpiredMessage()) {
          <div class="alert alert-info" role="alert">
            {{ auth.sessionExpiredMessage() }}
          </div>
        }
        @if (errorMessage()) {
          <div class="alert alert-error">{{ errorMessage() }}</div>
        }

        <form (ngSubmit)="onSubmit()">
          <div class="form-group">
            <label for="email">E-mailadres</label>
            <input
              id="email"
              name="email"
              type="email"
              class="form-control"
              required
              autocomplete="username"
              [ngModel]="email()"
              (ngModelChange)="email.set($event)"
              placeholder="naam@datacenter.local"
            />
          </div>

          <div class="form-group" style="margin-top: 0.9rem;">
            <label for="password">Wachtwoord</label>
            <input
              id="password"
              name="password"
              type="password"
              class="form-control"
              required
              autocomplete="current-password"
              [ngModel]="password()"
              (ngModelChange)="password.set($event)"
              placeholder="••••••••"
            />
          </div>

          <button
            type="submit"
            class="btn btn-primary"
            style="width: 100%; margin-top: 1.25rem;"
            [disabled]="loading()"
          >
            {{ loading() ? 'Bezig met inloggen...' : 'Inloggen' }}
          </button>
        </form>

        <div class="demo-section">
          <div class="demo-title">Snel invullen (seed testaccounts — wachtwoord: Password123!)</div>
          <div class="demo-grid">
            @for (acc of demoAccounts; track acc.email) {
              <button type="button" class="demo-btn" (click)="fillDemo(acc.email)">
                <span class="demo-label">{{ acc.label }}</span>
                <span class="demo-note">{{ acc.note }}</span>
              </button>
            }
          </div>
        </div>
      </div>
    </div>
  `,
  styles: `
    .login-page {
      position: relative;
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 1.5rem;
      background:
        radial-gradient(circle at 14% 18%, rgba(250, 212, 216, 0.42) 0%, transparent 42%),
        radial-gradient(circle at 86% 15%, rgba(190, 233, 232, 0.36) 0%, transparent 45%),
        radial-gradient(circle at 80% 88%, rgba(198, 15, 123, 0.52) 0%, transparent 46%),
        linear-gradient(135deg, var(--space-indigo) 0%, #3a3261 52%, #59255e 100%);
    }

    .login-theme-btn {
      position: absolute;
      top: 1.15rem;
      right: 1.25rem;
      padding: 0.45rem 0.85rem;
      border-radius: 999px;
      border: 1px solid rgba(190, 233, 232, 0.35);
      background: rgba(22, 19, 41, 0.55);
      backdrop-filter: blur(8px);
      color: var(--frozen-water);
      font-family: inherit;
      font-size: 0.8rem;
      font-weight: 600;
      cursor: pointer;
      transition: background-color 0.16s ease, border-color 0.16s ease;
    }

    .login-theme-btn:hover {
      background: rgba(198, 15, 123, 0.35);
      border-color: var(--petal-frost);
      color: #ffffff;
    }

    .login-card {
      position: relative;
      overflow: hidden;
      background: var(--card-bg);
      backdrop-filter: blur(12px);
      border: 1px solid var(--border-strong);
      border-radius: 16px;
      padding: 2.15rem 2rem 2rem;
      width: 100%;
      max-width: 480px;
      box-shadow: 0 28px 60px rgba(10, 8, 24, 0.45);
    }

    .login-card::before {
      content: '';
      position: absolute;
      top: 0;
      left: 0;
      right: 0;
      height: 5px;
      background: var(--gradient-accent);
    }

    .login-header {
      text-align: center;
      margin-bottom: 1.5rem;
    }

    .logo-box {
      width: 56px;
      height: 56px;
      margin: 0 auto 0.9rem;
      border-radius: 14px;
      background: var(--gradient-brand);
      color: #ffffff;
      font-weight: 800;
      font-size: 1.25rem;
      display: flex;
      align-items: center;
      justify-content: center;
      box-shadow: 0 10px 22px rgba(198, 15, 123, 0.3);
    }

    .login-header h1 {
      font-size: 1.45rem;
      font-weight: 800;
      color: var(--text-strong);
      margin-bottom: 0.25rem;
    }

    .demo-section {
      margin-top: 1.5rem;
      padding-top: 1.25rem;
      border-top: 1px solid var(--border);
    }

    .demo-title {
      font-size: 0.76rem;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--lavender-grey);
      margin-bottom: 0.7rem;
    }

    .demo-grid {
      display: grid;
      grid-template-columns: repeat(2, 1fr);
      gap: 0.55rem;
    }

    .demo-btn {
      text-align: left;
      padding: 0.6rem 0.75rem;
      border: 1px solid var(--border);
      border-radius: 9px;
      background: linear-gradient(
        135deg,
        rgba(190, 233, 232, 0.16) 0%,
        rgba(250, 212, 216, 0.16) 100%
      );
      cursor: pointer;
      display: flex;
      flex-direction: column;
      gap: 0.1rem;
      transition:
        border-color 0.16s ease,
        background 0.16s ease,
        transform 0.14s ease;
    }

    .demo-btn:hover {
      border-color: var(--hot-rose);
      background: var(--tabs-hover-bg);
      transform: translateY(-1px);
    }

    .demo-label {
      font-size: 0.84rem;
      font-weight: 700;
      color: var(--text-strong);
    }

    .demo-note {
      font-size: 0.75rem;
      color: var(--text-muted);
    }
  `,
})
export class LoginComponent {
  readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  readonly theme = inject(ThemeService);

  readonly email = signal('');
  readonly password = signal('');
  readonly loading = signal(false);
  readonly errorMessage = signal<string | null>(null);

  readonly demoAccounts: DemoAccount[] = [
    { label: 'Superadmin', email: 'superadmin@datacenter.local', note: 'Volledige toegang' },
    { label: 'NOC Admin', email: 'noc@datacenter.local', note: 'Clients & badgeowners' },
    { label: 'Security', email: 'security@datacenter.local', note: 'Alleen-lezen (badgeowners)' },
    { label: 'Client (CloudCore)', email: 'client.cloudcore@datacenter.local', note: 'CloudCore NV' },
    { label: 'Client (FinSecure)', email: 'client.finsecure@datacenter.local', note: 'FinSecure BV' },
    { label: 'Badgeowner', email: 'jan.devries@cloudcore.example', note: 'Eigen gegevens' },
  ];

  /** Vult de invoervelden met één van de lokale demo-accounts uit `seed.js`. */
  fillDemo(email: string): void {
    this.email.set(email);
    this.password.set('Password123!');
    this.errorMessage.set(null);
  }

  /** Verstuurt de inloggegevens, verwerkt eventuele 401/403/429-fouten en leidt door op basis van rol. */
  async onSubmit(): Promise<void> {
    this.errorMessage.set(null);
    this.auth.clearSessionExpiredMessage();
    this.loading.set(true);

    try {
      await this.auth.login(this.email().trim(), this.password());
      await this.router.navigate([this.auth.getDefaultRoute()]);
    } catch (err) {
      this.errorMessage.set(
        err instanceof ApiError ? err.message : 'Inloggen mislukt. Probeer opnieuw.'
      );
    } finally {
      this.loading.set(false);
    }
  }
}
