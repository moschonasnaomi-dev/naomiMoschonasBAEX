/**
 * Hoofd-layout (App Shell) voor alle ingelogde pagina's.
 *
 * Bevat:
 * - Linker zijbalk met dynamisch menu (gefilterd op de huidige RBAC-rol via `computed()`)
 * - Dark / Light mode schakelaar (`ThemeService`)
 * - Gebruikerssamenvatting met rol-badge, bedrijfsnaam en uitlogknop
 * - Hoofdinhoud (`<router-outlet />`) waarin de actieve pagina wordt gerenderd
 */
import { Component, computed, inject } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { UserRole } from '../core/models';
import { ApiService } from '../core/services/api.service';
import { AuthService } from '../core/services/auth.service';
import { ThemeService } from '../core/services/theme.service';

interface NavItem {
  label: string;
  route: string;
  roles: UserRole[];
}

// Navigatie-items per rol. Let op: SUPERADMIN ziet '/scanner' als 'Entry Point Scanner',
// terwijl SECURITY (read-only) exact dezelfde route ziet onder het label 'Toegangslogs'.
const NAV_ITEMS: NavItem[] = [
  { label: 'Dashboard', route: '/dashboard', roles: ['SUPERADMIN'] },
  { label: 'Locaties & Ruimtes', route: '/locations', roles: ['SUPERADMIN', 'CLIENT'] },
  { label: 'Companies', route: '/companies', roles: ['SUPERADMIN'] },
  { label: 'Gebruikers & Clients', route: '/users', roles: ['SUPERADMIN', 'NOC_ADMIN'] },
  {
    label: 'Badgeowners',
    route: '/badgeowners',
    roles: ['SUPERADMIN', 'NOC_ADMIN', 'SECURITY', 'CLIENT'],
  },
  {
    label: 'Entry Point Scanner',
    route: '/scanner',
    roles: ['SUPERADMIN'],
  },
  {
    label: 'Toegangslogs',
    route: '/scanner',
    roles: ['SECURITY'],
  },
  {
    label: 'Audit Trail',
    route: '/audit',
    roles: ['SUPERADMIN', 'SECURITY'],
  },
  {
    label: 'Mijn Profiel',
    route: '/profile',
    roles: ['SUPERADMIN', 'NOC_ADMIN', 'SECURITY', 'CLIENT', 'BADGEOWNER'],
  },
];

@Component({
  selector: 'app-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  template: `
    <div class="shell-layout">
      <aside class="sidebar">
        <div class="brand">
          <div class="brand-badge">DC</div>
          <div>
            <div class="brand-title">DC Badge System</div>
            <div class="brand-sub">Toegangsbeheer</div>
          </div>
        </div>

        <nav class="nav-list">
          @for (item of visibleNavItems(); track item.route) {
            <a
              class="nav-link"
              [routerLink]="item.route"
              routerLinkActive="active"
              [routerLinkActiveOptions]="{ exact: false }"
            >
              {{ item.label }}
            </a>
          }
        </nav>

        <div class="sidebar-footer">
          @if (auth.hasRole('SUPERADMIN')) {
            <a
              class="docs-link"
              [href]="apiDocsUrl"
              target="_blank"
              rel="noopener noreferrer"
              title="Open interactieve OpenAPI 3.0 API-documentatie in een nieuw tabblad"
            >
              <span>API Docs (OpenAPI)</span>
              <span aria-hidden="true">↗</span>
            </a>
          }
          <button
            type="button"
            class="theme-toggle"
            (click)="theme.toggle()"
            [attr.aria-pressed]="theme.isDark()"
            [title]="theme.isDark() ? 'Schakel naar Light mode' : 'Schakel naar Dark mode'"
          >
            <span class="theme-toggle-label">
              @if (theme.isDark()) {
                <svg class="theme-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
                </svg>
                <span>Dark mode</span>
              } @else {
                <svg class="theme-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <circle cx="12" cy="12" r="4" />
                  <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
                </svg>
                <span>Light mode</span>
              }
            </span>
            <span class="toggle-track" [class.dark]="theme.isDark()">
              <span class="toggle-thumb"></span>
            </span>
          </button>

          @if (auth.currentUser(); as user) {
            <div class="user-summary">
              <div class="user-name">{{ user.first_name }} {{ user.last_name }}</div>
              <div class="user-meta">
                <span class="role-pill">{{ roleLabel(user.role) }}</span>
              </div>
              @if (user.company_name) {
                <div class="user-company">{{ user.company_name }}</div>
              }
            </div>
          }
          <button type="button" class="btn-logout" (click)="auth.logout()">Uitloggen</button>
        </div>
      </aside>

      <main class="main-content">
        <router-outlet />
      </main>
    </div>
  `,
  styles: `
    .shell-layout {
      display: grid;
      grid-template-columns: 260px 1fr;
      min-height: 100vh;
    }

    .sidebar {
      background: var(--sidebar-bg);
      color: #f8f7fc;
      display: flex;
      flex-direction: column;
      padding: 1.25rem;
      position: sticky;
      top: 0;
      height: 100vh;
      overflow-y: auto;
      border-right: 1px solid rgba(250, 212, 216, 0.14);
    }

    .brand {
      display: flex;
      align-items: center;
      gap: 0.75rem;
      padding-bottom: 1.25rem;
      margin-bottom: 1rem;
      border-bottom: 1px solid rgba(190, 233, 232, 0.18);
    }

    .brand-badge {
      width: 42px;
      height: 42px;
      border-radius: 11px;
      background: linear-gradient(135deg, var(--hot-rose) 0%, #9b1b6f 70%, var(--space-indigo) 100%);
      border: 1px solid rgba(250, 212, 216, 0.45);
      box-shadow: 0 6px 16px rgba(198, 15, 123, 0.35);
      display: flex;
      align-items: center;
      justify-content: center;
      font-weight: 800;
      font-size: 0.95rem;
      letter-spacing: 0.04em;
      color: #ffffff;
    }

    .brand-title {
      font-weight: 700;
      font-size: 1rem;
      color: #ffffff;
    }

    .brand-sub {
      font-size: 0.78rem;
      color: var(--petal-frost);
      opacity: 0.9;
    }

    .nav-list {
      display: flex;
      flex-direction: column;
      gap: 0.35rem;
      flex: 1;
    }

    .nav-link {
      display: block;
      padding: 0.68rem 0.95rem;
      border-radius: 9px;
      color: #d6dae8;
      text-decoration: none;
      font-size: 0.92rem;
      font-weight: 500;
      transition:
        background 0.16s ease,
        color 0.16s ease,
        transform 0.14s ease,
        box-shadow 0.16s ease;
    }

    .nav-link:hover {
      background: var(--sidebar-hover);
      color: #ffffff;
      transform: translateX(2px);
    }

    .nav-link.active {
      background: var(--gradient-primary);
      color: #ffffff;
      font-weight: 600;
      box-shadow: 0 6px 16px rgba(198, 15, 123, 0.32);
    }

    .sidebar-footer {
      padding-top: 1rem;
      border-top: 1px solid rgba(190, 233, 232, 0.18);
      display: flex;
      flex-direction: column;
      gap: 0.75rem;
    }

    .theme-toggle {
      width: 100%;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.6rem;
      padding: 0.55rem 0.75rem;
      border-radius: 10px;
      border: 1px solid rgba(190, 233, 232, 0.24);
      background: rgba(190, 233, 232, 0.08);
      color: #eef0fa;
      font-family: inherit;
      font-size: 0.84rem;
      font-weight: 600;
      cursor: pointer;
      transition:
        background-color 0.18s ease,
        border-color 0.18s ease,
        transform 0.14s ease;
    }

    .theme-toggle:hover {
      background: rgba(190, 233, 232, 0.16);
      border-color: rgba(190, 233, 232, 0.45);
    }

    .docs-link {
      width: 100%;
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 0.5rem 0.75rem;
      border-radius: 10px;
      border: 1px solid rgba(190, 233, 232, 0.22);
      background: rgba(190, 233, 232, 0.06);
      color: var(--frozen-water);
      text-decoration: none;
      font-size: 0.83rem;
      font-weight: 600;
      transition:
        background-color 0.18s ease,
        border-color 0.18s ease;
    }

    .docs-link:hover {
      background: rgba(190, 233, 232, 0.15);
      border-color: rgba(190, 233, 232, 0.45);
      color: #ffffff;
    }

    .theme-toggle-label {
      display: inline-flex;
      align-items: center;
      gap: 0.5rem;
    }

    .theme-icon {
      width: 16px;
      height: 16px;
      color: var(--frozen-water);
      flex-shrink: 0;
    }

    .toggle-track {
      position: relative;
      width: 38px;
      height: 21px;
      border-radius: 999px;
      background: rgba(250, 212, 216, 0.28);
      border: 1px solid rgba(250, 212, 216, 0.4);
      transition: background-color 0.2s ease, border-color 0.2s ease;
      flex-shrink: 0;
    }

    .toggle-track.dark {
      background: var(--gradient-primary);
      border-color: rgba(250, 212, 216, 0.5);
    }

    .toggle-thumb {
      position: absolute;
      top: 2px;
      left: 2px;
      width: 15px;
      height: 15px;
      border-radius: 999px;
      background: #ffffff;
      box-shadow: 0 2px 5px rgba(0, 0, 0, 0.25);
      transition: transform 0.2s ease;
    }

    .toggle-track.dark .toggle-thumb {
      transform: translateX(17px);
      background: var(--frozen-water);
    }

    .user-name {
      font-weight: 600;
      font-size: 0.92rem;
      color: #ffffff;
    }

    .user-meta {
      margin-top: 0.25rem;
    }

    .role-pill {
      display: inline-block;
      padding: 0.18rem 0.6rem;
      border-radius: 999px;
      background: rgba(190, 233, 232, 0.16);
      border: 1px solid rgba(190, 233, 232, 0.4);
      color: var(--frozen-water);
      font-size: 0.72rem;
      font-weight: 700;
      letter-spacing: 0.04em;
    }

    .user-company {
      margin-top: 0.28rem;
      font-size: 0.8rem;
      color: var(--petal-frost);
      opacity: 0.85;
    }

    .btn-logout {
      width: 100%;
      padding: 0.58rem;
      border-radius: 9px;
      border: 1px solid rgba(250, 212, 216, 0.32);
      background: rgba(250, 212, 216, 0.08);
      color: var(--petal-frost);
      font-weight: 600;
      cursor: pointer;
      transition:
        background-color 0.16s ease,
        border-color 0.16s ease,
        color 0.16s ease;
    }

    .btn-logout:hover {
      background: rgba(198, 15, 123, 0.28);
      border-color: var(--hot-rose);
      color: #ffffff;
    }

    .main-content {
      padding: 1.75rem 2rem;
      max-width: 1320px;
      width: 100%;
      margin: 0 auto;
    }

    @media (max-width: 900px) {
      .shell-layout {
        grid-template-columns: 1fr;
      }

      .sidebar {
        position: static;
        height: auto;
      }

      .main-content {
        padding: 1.25rem;
      }
    }
  `,
})
export class ShellComponent {
  private readonly api = inject(ApiService);
  readonly auth = inject(AuthService);
  readonly theme = inject(ThemeService);
  // Link naar de zelfstandige OpenAPI 3.0.3 API Explorer op de Express-backend (alleen zichtbaar voor SUPERADMIN)
  readonly apiDocsUrl = `${this.api.baseUrl}/docs`;

  // Reactief menu: toont uitsluitend links waarvoor de ingelogde gebruiker rechten heeft
  readonly visibleNavItems = computed(() => {
    const role = this.auth.role();
    if (!role) return [];
    return NAV_ITEMS.filter((item) => item.roles.includes(role));
  });

  roleLabel(role: UserRole): string {
    switch (role) {
      case 'SUPERADMIN':
        return 'Superadmin';
      case 'NOC_ADMIN':
        return 'NOC Admin';
      case 'SECURITY':
        return 'Security (Read-only)';
      case 'CLIENT':
        return 'Client';
      case 'BADGEOWNER':
        return 'Badgeowner';
    }
  }
}
