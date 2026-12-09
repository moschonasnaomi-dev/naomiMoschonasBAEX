import { Component, computed, inject } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { UserRole } from '../core/models';
import { AuthService } from '../core/services/auth.service';

interface NavItem {
  label: string;
  route: string;
  roles: UserRole[];
}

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
      background:
        radial-gradient(circle at 10% 0%, rgba(198, 15, 123, 0.28) 0%, transparent 42%),
        radial-gradient(circle at 100% 95%, rgba(190, 233, 232, 0.16) 0%, transparent 45%),
        linear-gradient(180deg, var(--space-indigo) 0%, #221d3b 100%);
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
  readonly auth = inject(AuthService);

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
