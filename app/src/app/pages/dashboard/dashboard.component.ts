import { DatePipe } from '@angular/common';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AccessLog, BadgeOwner, Company, Datacenter, ServerRoom } from '../../core/models';
import { ApiError } from '../../core/services/api.service';
import { AuthService } from '../../core/services/auth.service';
import { DatacenterApiService } from '../../core/services/datacenter-api.service';

@Component({
  selector: 'app-dashboard',
  imports: [DatePipe, RouterLink],
  template: `
    <div class="page-header">
      <div>
        <h1>Dashboard</h1>
        <p class="page-subtitle">
          Overzicht van datacenters, serverruimtes, actieve badges en recente scannermeldingen.
        </p>
      </div>
      <button type="button" class="btn btn-secondary" (click)="loadDashboard()" [disabled]="loading()">
        {{ loading() ? 'Laden...' : 'Vernieuwen' }}
      </button>
    </div>

    @if (errorMessage()) {
      <div class="alert alert-error">{{ errorMessage() }}</div>
    }

    <div class="grid-stats">
      <div class="stat-card">
        <div class="stat-label">Datacenters</div>
        <div class="stat-value">{{ datacenters().length }}</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">Serverruimtes</div>
        <div class="stat-value">{{ serverRooms().length }}</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">Companies</div>
        <div class="stat-value">{{ companies().length }}</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">Badgeowners</div>
        <div class="stat-value">{{ badgeowners().length }}</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">Actieve badges</div>
        <div class="stat-value" style="color: var(--success);">{{ activeBadgeCount() }}</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">Verlopen / Geblokkeerd</div>
        <div class="stat-value" style="color: var(--danger);">{{ blockedBadgeCount() }}</div>
      </div>
    </div>

    <div class="card">
      <div class="card-header">
        <h2 class="card-title">Recente Entry Point Scans</h2>
        <a routerLink="/scanner" class="btn btn-primary btn-sm">Naar Scanner Simulator</a>
      </div>

      @if (logs().length === 0) {
        <p class="muted">Nog geen scanneractiviteit geregistreerd.</p>
      } @else {
        <div class="table-wrapper">
          <table class="data-table">
            <thead>
              <tr>
                <th>Tijdstip</th>
                <th>Badge</th>
                <th>Badgeowner</th>
                <th>Serverruimte</th>
                <th>Resultaat</th>
                <th>Reden</th>
              </tr>
            </thead>
            <tbody>
              @for (log of logs(); track log.id) {
                <tr>
                  <td class="muted">{{ log.scanned_at | date: 'dd-MM-yyyy HH:mm:ss' }}</td>
                  <td class="mono">{{ log.badge_code }}</td>
                  <td>
                    @if (log.owner_first_name) {
                      {{ log.owner_first_name }} {{ log.owner_last_name }}
                      @if (log.company_name) {
                        <div class="muted">{{ log.company_name }}</div>
                      }
                    } @else {
                      <span class="muted">Onbekend</span>
                    }
                  </td>
                  <td>
                    @if (log.server_room_code) {
                      <strong>{{ log.server_room_code }}</strong>
                      <div class="muted">{{ log.datacenter_code }} / {{ log.hall_name }}</div>
                    } @else {
                      <span class="muted">Onbekend</span>
                    }
                  </td>
                  <td>
                    <span class="badge" [class.badge-granted]="log.granted" [class.badge-denied]="!log.granted">
                      {{ log.granted ? 'TOEGANG' : 'GEWEIGERD' }}
                    </span>
                  </td>
                  <td>{{ log.reason }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
    </div>
  `,
})
export class DashboardComponent implements OnInit {
  private readonly api = inject(DatacenterApiService);
  readonly auth = inject(AuthService);

  readonly loading = signal(false);
  readonly errorMessage = signal<string | null>(null);
  readonly datacenters = signal<Datacenter[]>([]);
  readonly serverRooms = signal<ServerRoom[]>([]);
  readonly companies = signal<Company[]>([]);
  readonly badgeowners = signal<BadgeOwner[]>([]);
  readonly logs = signal<AccessLog[]>([]);

  readonly activeBadgeCount = computed(
    () => this.badgeowners().filter((b) => b.badge?.effective_status === 'ACTIVE').length
  );

  readonly blockedBadgeCount = computed(
    () =>
      this.badgeowners().filter(
        (b) => b.badge && b.badge.effective_status !== 'ACTIVE'
      ).length
  );

  async ngOnInit(): Promise<void> {
    await this.loadDashboard();
  }

  async loadDashboard(): Promise<void> {
    this.loading.set(true);
    this.errorMessage.set(null);

    try {
      const [datacenters, serverRooms, companies, badgeowners, logs] = await Promise.all([
        this.api.getDatacenters(),
        this.api.getServerRooms(),
        this.api.getCompanies(),
        this.api.getBadgeOwners(),
        this.api.getAccessLogs(15),
      ]);

      this.datacenters.set(datacenters);
      this.serverRooms.set(serverRooms);
      this.companies.set(companies);
      this.badgeowners.set(badgeowners);
      this.logs.set(logs);
    } catch (err) {
      this.errorMessage.set(
        err instanceof ApiError ? err.message : 'Kon dashboardgegevens niet laden.'
      );
    } finally {
      this.loading.set(false);
    }
  }
}
