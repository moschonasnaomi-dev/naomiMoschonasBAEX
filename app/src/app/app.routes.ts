/**
 * Client-side routing en rolgebaseerde route-guards.
 *
 * Structuur:
 * - `/login`: publieke loginpagina (beschermd met `guestGuard` zodat ingelogde gebruikers
 *   automatisch naar hun eigen startpagina gaan).
 * - Alle beveiligde pagina's draaien binnen `ShellComponent` (sidebar + `<router-outlet>`)
 *   achter `authGuard`, aangevuld met `roleGuard(...)` per pagina.
 *
 * Let op voor verdediging: frontend route-guards verbeteren uitsluitend de UX;
 * de echte beveiliging en RBAC worden altijd hard op de Express-backend afgedwongen.
 */
import { Routes } from '@angular/router';
import { authGuard, defaultRouteGuard, guestGuard, roleGuard } from './core/guards/auth.guard';
import { ShellComponent } from './layout/shell.component';
import { AuditComponent } from './pages/audit/audit.component';
import { BadgeownersComponent } from './pages/badgeowners/badgeowners.component';
import { CompaniesComponent } from './pages/companies/companies.component';
import { DashboardComponent } from './pages/dashboard/dashboard.component';
import { LocationsComponent } from './pages/locations/locations.component';
import { LoginComponent } from './pages/login/login.component';
import { ProfileComponent } from './pages/profile/profile.component';
import { ScannerComponent } from './pages/scanner/scanner.component';
import { UsersComponent } from './pages/users/users.component';

export const routes: Routes = [
  {
    path: 'login',
    component: LoginComponent,
    canActivate: [guestGuard],
  },
  {
    path: '',
    component: ShellComponent,
    canActivate: [authGuard],
    children: [
      {
        path: 'dashboard',
        component: DashboardComponent,
        canActivate: [roleGuard('SUPERADMIN')],
      },
      {
        path: 'locations',
        component: LocationsComponent,
        canActivate: [roleGuard('SUPERADMIN', 'CLIENT')],
      },
      {
        path: 'companies',
        component: CompaniesComponent,
        canActivate: [roleGuard('SUPERADMIN')],
      },
      {
        path: 'users',
        component: UsersComponent,
        canActivate: [roleGuard('SUPERADMIN', 'NOC_ADMIN')],
      },
      {
        path: 'badgeowners',
        component: BadgeownersComponent,
        canActivate: [roleGuard('SUPERADMIN', 'NOC_ADMIN', 'SECURITY', 'CLIENT')],
      },
      {
        path: 'scanner',
        component: ScannerComponent,
        canActivate: [roleGuard('SUPERADMIN', 'SECURITY')],
      },
      {
        // Admin Audit Trail: strikt read-only overzicht van beheermutaties voor SUPERADMIN & SECURITY
        path: 'audit',
        component: AuditComponent,
        canActivate: [roleGuard('SUPERADMIN', 'SECURITY')],
      },
      {
        // Elke ingelogde rol mag het eigen profiel openen (SECURITY alleen read-only)
        path: 'profile',
        component: ProfileComponent,
      },
      {
        // Lege root-URL stuurt via defaultRouteGuard door naar de startpagina van de huidige rol
        path: '',
        pathMatch: 'full',
        canActivate: [defaultRouteGuard],
        component: ProfileComponent,
      },
    ],
  },
  {
    // Onbekende URL's terugleiden naar `/login` (guestGuard stuurt ingelogde gebruikers verder)
    path: '**',
    redirectTo: 'login',
  },
];
