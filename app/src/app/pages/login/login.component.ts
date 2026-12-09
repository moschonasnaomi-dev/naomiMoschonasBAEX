import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { ApiError } from '../../core/services/api.service';
import { AuthService } from '../../core/services/auth.service';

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
      <div class="login-card">
        <div class="login-header">
          <div class="logo-box">DC</div>
          <h1>Datacenter Badge Beheer</h1>
          <p class="muted">Log in met je account om toegang en badges te beheren.</p>
        </div>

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
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 1.5rem;
      background: linear-gradient(135deg, #0f172a 0%, #1e293b 55%, #1d4ed8 100%);
    }

    .login-card {
      background: #ffffff;
      border-radius: 14px;
      padding: 2rem;
      width: 100%;
      max-width: 480px;
      box-shadow: 0 25px 50px rgba(15, 23, 42, 0.35);
    }

    .login-header {
      text-align: center;
      margin-bottom: 1.5rem;
    }

    .logo-box {
      width: 52px;
      height: 52px;
      margin: 0 auto 0.85rem;
      border-radius: 12px;
      background: var(--primary);
      color: #ffffff;
      font-weight: 800;
      font-size: 1.2rem;
      display: flex;
      align-items: center;
      justify-content: center;
    }

    .login-header h1 {
      font-size: 1.4rem;
      margin-bottom: 0.25rem;
    }

    .demo-section {
      margin-top: 1.5rem;
      padding-top: 1.25rem;
      border-top: 1px solid var(--border);
    }

    .demo-title {
      font-size: 0.78rem;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.03em;
      color: var(--text-muted);
      margin-bottom: 0.65rem;
    }

    .demo-grid {
      display: grid;
      grid-template-columns: repeat(2, 1fr);
      gap: 0.5rem;
    }

    .demo-btn {
      text-align: left;
      padding: 0.55rem 0.7rem;
      border: 1px solid var(--border);
      border-radius: 8px;
      background: var(--surface-subtle);
      cursor: pointer;
      display: flex;
      flex-direction: column;
      gap: 0.1rem;
    }

    .demo-btn:hover {
      border-color: var(--primary);
      background: #eff6ff;
    }

    .demo-label {
      font-size: 0.84rem;
      font-weight: 700;
      color: var(--text);
    }

    .demo-note {
      font-size: 0.75rem;
      color: var(--text-muted);
    }
  `,
})
export class LoginComponent {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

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

  fillDemo(email: string): void {
    this.email.set(email);
    this.password.set('Password123!');
    this.errorMessage.set(null);
  }

  async onSubmit(): Promise<void> {
    this.errorMessage.set(null);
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
