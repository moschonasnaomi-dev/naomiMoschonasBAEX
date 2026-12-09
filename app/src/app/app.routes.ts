import { Routes } from '@angular/router';
import { authGuard, defaultRouteGuard, guestGuard, roleGuard } from './core/guards/auth.guard';
import { ShellComponent } from './layout/shell.component';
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
        canActivate: [roleGuard('SUPERADMIN', 'NOC_ADMIN')],
      },
      {
        path: 'locations',
        component: LocationsComponent,
        canActivate: [roleGuard('SUPERADMIN', 'NOC_ADMIN', 'CLIENT')],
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
        canActivate: [roleGuard('SUPERADMIN', 'NOC_ADMIN', 'SECURITY')],
      },
      {
        path: 'profile',
        component: ProfileComponent,
      },
      {
        path: '',
        pathMatch: 'full',
        canActivate: [defaultRouteGuard],
        component: ProfileComponent,
      },
    ],
  },
  {
    path: '**',
    redirectTo: 'login',
  },
];
