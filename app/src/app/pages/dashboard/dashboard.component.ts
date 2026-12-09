import { DatePipe } from '@angular/common';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  AccessLog,
  BadgeOwner,
  Company,
  Datacenter,
  ExpiringBadge,
  ScannerAnalytics,
  ServerRoom,
  SuspiciousAlert,
} from '../../core/models';
import { ApiError } from '../../core/services/api.service';
import { AuthService } from '../../core/services/auth.service';
import { DatacenterApiService } from '../../core/services/datacenter-api.service';

@Component({
  selector: 'app-dashboard',
  imports: [DatePipe, RouterLink],
  template: `
    <div class="page-header">
      <div>
        <h1>Dashboard & Analytics</h1>
        <p class="page-subtitle">
          Realtime overzicht van datacenters, scan-statistieken, verloop-radar en beveiligingsalerts.
        </p>
      </div>
      <div class="header-actions">
        <a routerLink="/locations" class="btn btn-secondary">Visuele Plattegrond</a>
        <button type="button" class="btn btn-secondary" (click)="loadDashboard()" [disabled]="loading()">
          {{ loading() ? 'Laden...' : 'Vernieuwen' }}
        </button>
      </div>
    </div>

    @if (errorMessage()) {
      <div class="alert alert-error">{{ errorMessage() }}</div>
    }
    @if (actionMessage()) {
      <div class="alert alert-success">{{ actionMessage() }}</div>
    }

    <!-- KPI KAARTEN -->
    <div class="grid-stats">
      <div class="stat-card">
        <div class="stat-label">Datacenters</div>
        <div class="stat-value">{{ datacenters().length }}</div>
        <div class="stat-meta">{{ serverRooms().length }} serverruimtes totaal</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">Bezettingsgraad</div>
        <div class="stat-value">{{ overallOccupancyRate() }}%</div>
        <div class="stat-meta">{{ assignedRoomCount() }} / {{ serverRooms().length }} cages bezet</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">Companies</div>
        <div class="stat-value">{{ companies().length }}</div>
        <div class="stat-meta">{{ badgeowners().length }} badgeowners</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">Actieve badges</div>
        <div class="stat-value" style="color: var(--success);">{{ activeBadgeCount() }}</div>
        <div class="stat-meta">{{ expiringCount() }} verloopt &lt; 7 dagen</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">Verlopen / Geblokkeerd</div>
        <div class="stat-value" style="color: var(--danger);">{{ blockedBadgeCount() }}</div>
        <div class="stat-meta">Inactief, verlopen of ingetrokken</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">Security Alerts</div>
        <div
          class="stat-value"
          [style.color]="alertCount() > 0 ? 'var(--danger)' : 'var(--success)'"
        >
          {{ alertCount() }}
        </div>
        <div class="stat-meta">
          {{ analytics()?.totals?.total_scans ?? 0 }} scans ({{ analytics()?.totals?.grant_rate ?? 0 }}% OK)
        </div>
      </div>
    </div>

    <!-- SECURITY ALERTS & VERLOOP-RADAR -->
    <div class="ops-grid">
      <!-- Verdachte activiteit -->
      <div class="card alert-panel" [class.has-alerts]="alertCount() > 0">
        <div class="card-header">
          <div class="title-with-dot">
            <span class="status-dot" [class.dot-danger]="alertCount() > 0" [class.dot-ok]="alertCount() === 0"></span>
            <h2 class="card-title">Security Alerts — Verdachte Activiteit</h2>
          </div>
          <span class="badge" [class.badge-denied]="alertCount() > 0" [class.badge-granted]="alertCount() === 0">
            {{ alertCount() > 0 ? alertCount() + ' actief' : 'Alles veilig' }}
          </span>
        </div>

        <p class="muted" style="margin-bottom: 0.9rem;">
          Automatische detectie bij 3 of meer geweigerde scanpogingen binnen 24 uur voor dezelfde badge.
        </p>

        @if (suspiciousAlerts().length === 0) {
          <div class="empty-safe">
            Geen verdachte scanpatronen gedetecteerd in de afgelopen 24 uur.
          </div>
        } @else {
          <div class="alert-list">
            @for (alert of suspiciousAlerts(); track alert.badge_code) {
              <div class="alert-row">
                <div class="alert-row-main">
                  <div class="alert-row-top">
                    <span class="mono"><strong>{{ alert.badge_code }}</strong></span>
                    <span class="badge badge-denied">{{ alert.denied_count }}× geweigerd</span>
                    @if (alert.effective_status) {
                      <span [class]="'badge badge-' + alert.effective_status.toLowerCase()">
                        {{ alert.effective_status }}
                      </span>
                    }
                  </div>
                  <div class="alert-owner">
                    @if (alert.owner_name) {
                      <strong>{{ alert.owner_name }}</strong>
                      @if (alert.company_name) {
                        <span class="muted"> — {{ alert.company_name }}</span>
                      }
                    } @else {
                      <span class="muted">Onbekende badge (niet geregistreerd)</span>
                    }
                  </div>
                  <div class="muted alert-detail">
                    Laatste poging: {{ alert.last_reason }}
                    @if (alert.last_room_code) {
                      op <span class="mono">{{ alert.last_room_code }}</span>
                    }
                    @if (alert.last_attempt_at) {
                      ({{ alert.last_attempt_at | date: 'dd-MM HH:mm' }})
                    }
                  </div>
                </div>

                <div class="alert-row-actions">
                  @if (alert.can_revoke && alert.badgeowner_id) {
                    <button
                      type="button"
                      class="btn btn-danger btn-sm"
                      [disabled]="busyActionId() === 'revoke-' + alert.badgeowner_id"
                      (click)="quickRevokeBadge(alert)"
                    >
                      {{
                        busyActionId() === 'revoke-' + alert.badgeowner_id
                          ? 'Intrekken...'
                          : 'Noodstop: Intrekken'
                      }}
                    </button>
                  } @else if (alert.badge_status === 'REVOKED') {
                    <span class="badge badge-neutral">Al ingetrokken</span>
                  }
                </div>
              </div>
            }
          </div>
        }
      </div>

      <!-- Verloop-radar -->
      <div class="card">
        <div class="card-header">
          <div class="title-with-dot">
            <span
              class="status-dot"
              [class.dot-warn]="expiringCount() > 0"
              [class.dot-ok]="expiringCount() === 0"
            ></span>
            <h2 class="card-title">Verloop-radar — Tijdelijke Badges (&lt; 7 dagen)</h2>
          </div>
          <a routerLink="/badgeowners" class="btn btn-secondary btn-sm">Alle badges</a>
        </div>

        <p class="muted" style="margin-bottom: 0.9rem;">
          Actieve tijdelijke badges die binnen 7 dagen verlopen. Verleng direct met 30 dagen indien nodig.
        </p>

        @if (expiringBadges().length === 0) {
          <div class="empty-safe">
            Geen tijdelijke badges die binnen 7 dagen verlopen.
          </div>
        } @else {
          <div class="alert-list">
            @for (item of expiringBadges(); track item.badge_id) {
              <div class="expiring-row">
                <div>
                  <div class="alert-row-top">
                    <span class="mono"><strong>{{ item.badge_code }}</strong></span>
                    <span
                      class="badge"
                      [class.badge-denied]="item.days_remaining <= 2"
                      [class.badge-pending]="item.days_remaining > 2"
                    >
                      @if (item.hours_remaining < 24) {
                        Nog {{ item.hours_remaining }}u
                      } @else {
                        Nog {{ item.days_remaining }} {{ item.days_remaining === 1 ? 'dag' : 'dagen' }}
                      }
                    </span>
                  </div>
                  <div class="alert-owner">
                    <strong>{{ item.first_name }} {{ item.last_name }}</strong>
                    @if (item.company_name) {
                      <span class="muted"> — {{ item.company_name }}</span>
                    }
                  </div>
                  <div class="muted alert-detail">
                    Verloopt op {{ item.valid_until | date: 'dd-MM-yyyy HH:mm' }}
                  </div>
                </div>

                <div class="alert-row-actions">
                  <button
                    type="button"
                    class="btn btn-primary btn-sm"
                    [disabled]="busyActionId() === 'extend-' + item.badgeowner_id"
                    (click)="quickExtendBadge(item)"
                  >
                    {{
                      busyActionId() === 'extend-' + item.badgeowner_id
                        ? 'Verlengen...'
                        : '+30 dagen'
                    }}
                  </button>
                </div>
              </div>
            }
          </div>
        }
      </div>
    </div>

    <!-- ANALYTICS GRAFIEKEN -->
    @if (analytics(); as stats) {
      <div class="analytics-grid">
        <!-- 7-daagse bar chart -->
        <div class="card chart-card-wide">
          <div class="card-header">
            <h2 class="card-title">Scan-activiteit (Laatste 7 dagen)</h2>
            <div class="chart-legend">
              <span class="legend-item"><span class="legend-swatch swatch-granted"></span> Verleend</span>
              <span class="legend-item"><span class="legend-swatch swatch-denied"></span> Geweigerd</span>
            </div>
          </div>

          <div class="bar-chart">
            @for (day of stats.daily_activity; track day.date) {
              <div
                class="bar-col"
                [title]="day.date + ': ' + day.granted + ' verleend, ' + day.denied + ' geweigerd'"
              >
                <div class="bar-total muted">{{ day.total > 0 ? day.total : '' }}</div>
                <div class="bar-track">
                  <div class="bar-pair">
                    <div
                      class="bar-fill bar-granted"
                      [style.height.%]="barHeightPercent(day.granted)"
                    ></div>
                    <div
                      class="bar-fill bar-denied"
                      [style.height.%]="barHeightPercent(day.denied)"
                    ></div>
                  </div>
                </div>
                <div class="bar-label">{{ day.label }}</div>
              </div>
            }
          </div>
        </div>

        <!-- Donut chart toegangsratio -->
        <div class="card">
          <div class="card-header">
            <h2 class="card-title">Toegangsratio</h2>
            <span class="muted">{{ stats.totals.total_scans }} scans</span>
          </div>

          <div class="donut-layout">
            <svg class="donut-svg" viewBox="0 0 120 120" aria-label="Toegangsratio grafiek">
              <circle class="donut-bg" cx="60" cy="60" r="46" />
              <circle
                class="donut-denied"
                cx="60"
                cy="60"
                r="46"
                [attr.stroke-dasharray]="donutCircumference"
                [attr.stroke-dashoffset]="stats.totals.total_scans > 0 ? 0 : donutCircumference"
              />
              <circle
                class="donut-granted"
                cx="60"
                cy="60"
                r="46"
                [attr.stroke-dasharray]="donutCircumference"
                [attr.stroke-dashoffset]="grantedDashOffset()"
              />
              <text x="60" y="56" text-anchor="middle" class="donut-pct">
                {{ stats.totals.grant_rate }}%
              </text>
              <text x="60" y="73" text-anchor="middle" class="donut-sub">VERLEEND</text>
            </svg>

            <div class="donut-stats">
              <div class="donut-stat-row">
                <span class="legend-swatch swatch-granted"></span>
                <span>Verleend</span>
                <strong>{{ stats.totals.granted_scans }}</strong>
              </div>
              <div class="donut-stat-row">
                <span class="legend-swatch swatch-denied"></span>
                <span>Geweigerd</span>
                <strong>{{ stats.totals.denied_scans }}</strong>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div class="ops-grid">
        <!-- Top weigeringsredenen -->
        <div class="card">
          <div class="card-header">
            <h2 class="card-title">Top Weigeringsredenen</h2>
            <a routerLink="/scanner" class="btn btn-secondary btn-sm">Filter in logs</a>
          </div>

          @if (stats.top_denial_reasons.length === 0) {
            <p class="muted">Nog geen geweigerde scans geregistreerd.</p>
          } @else {
            <div class="reason-bars">
              @for (item of stats.top_denial_reasons; track item.reason) {
                <div class="reason-row">
                  <div class="reason-header">
                    <span class="reason-text">{{ item.reason }}</span>
                    <strong class="mono">{{ item.count }}×</strong>
                  </div>
                  <div class="progress-track">
                    <div
                      class="progress-fill progress-denied"
                      [style.width.%]="reasonWidthPercent(item.count)"
                    ></div>
                  </div>
                </div>
              }
            </div>
          }
        </div>

        <!-- Bezetting per datacenter -->
        <div class="card">
          <div class="card-header">
            <h2 class="card-title">Datacenter Bezetting & Actieve Badges</h2>
            <a routerLink="/locations" class="btn btn-secondary btn-sm">Plattegrond openen</a>
          </div>

          @if (stats.datacenter_occupancy.length === 0) {
            <p class="muted">Nog geen datacenters geconfigureerd.</p>
          } @else {
            <div class="dc-occ-list">
              @for (dc of stats.datacenter_occupancy; track dc.id) {
                <div class="dc-occ-item">
                  <div class="dc-occ-top">
                    <div>
                      <span class="mono"><strong>{{ dc.code }}</strong></span>
                      <span style="margin-left: 0.45rem; font-weight: 600;">{{ dc.name }}</span>
                      <span class="muted"> ({{ dc.city }})</span>
                    </div>
                    <span class="badge badge-info">{{ dc.occupancy_rate }}% bezet</span>
                  </div>
                  <div class="progress-track">
                    <div
                      class="progress-fill progress-granted"
                      [style.width.%]="dc.occupancy_rate"
                    ></div>
                  </div>
                  <div class="dc-occ-meta muted">
                    <span>{{ dc.assigned_rooms }} / {{ dc.total_rooms }} ruimtes toegewezen ({{ dc.free_rooms }} vrij)</span>
                    <span><strong>{{ dc.active_badges }}</strong> actieve badges</span>
                  </div>
                </div>
              }
            </div>
          }
        </div>
      </div>
    }

    <!-- RECENTE SCANS -->
    <div class="card">
      <div class="card-header">
        <h2 class="card-title">Recente Entry Point Scans</h2>
        <a routerLink="/scanner" class="btn btn-primary btn-sm">Naar Scanner & Volledige Logs</a>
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
                  <td class="mono"><strong>{{ log.badge_code }}</strong></td>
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
                      <strong class="mono">{{ log.server_room_code }}</strong>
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
  styles: `
    .stat-meta {
      margin-top: 0.2rem;
      font-size: 0.78rem;
      color: var(--text-muted);
    }

    .ops-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(380px, 1fr));
      gap: 1.25rem;
      margin-bottom: 1.25rem;
    }

    .ops-grid .card,
    .analytics-grid .card {
      margin-bottom: 0;
    }

    .analytics-grid {
      display: grid;
      grid-template-columns: 2fr 1fr;
      gap: 1.25rem;
      margin-bottom: 1.25rem;
    }

    .alert-panel.has-alerts {
      border-color: rgba(198, 15, 123, 0.45);
      box-shadow: 0 8px 24px rgba(198, 15, 123, 0.12);
    }

    .title-with-dot {
      display: flex;
      align-items: center;
      gap: 0.55rem;
    }

    .status-dot {
      width: 10px;
      height: 10px;
      border-radius: 999px;
      flex-shrink: 0;
    }

    .dot-ok {
      background: var(--success);
      box-shadow: 0 0 0 4px rgba(14, 124, 123, 0.16);
    }

    .dot-warn {
      background: var(--warning);
      box-shadow: 0 0 0 4px rgba(180, 83, 9, 0.18);
    }

    .dot-danger {
      background: var(--hot-rose);
      box-shadow: 0 0 0 4px rgba(198, 15, 123, 0.22);
      animation: pulseAlert 1.8s infinite;
    }

    @keyframes pulseAlert {
      0%, 100% {
        box-shadow: 0 0 0 3px rgba(198, 15, 123, 0.28);
      }
      50% {
        box-shadow: 0 0 0 8px rgba(198, 15, 123, 0.05);
      }
    }

    .alert-list {
      display: flex;
      flex-direction: column;
      gap: 0.7rem;
    }

    .alert-row,
    .expiring-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.85rem;
      padding: 0.8rem 0.95rem;
      border-radius: 10px;
      border: 1px solid var(--border);
      background: var(--surface-subtle);
    }

    .alert-row {
      border-color: rgba(198, 15, 123, 0.28);
      background: rgba(250, 212, 216, 0.24);
    }

    .expiring-row {
      border-color: rgba(180, 83, 9, 0.28);
      background: rgba(254, 244, 230, 0.65);
    }

    .alert-row-top {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.45rem;
      margin-bottom: 0.2rem;
    }

    .alert-owner {
      font-size: 0.9rem;
    }

    .alert-detail {
      font-size: 0.8rem;
      margin-top: 0.15rem;
    }

    .alert-row-actions {
      flex-shrink: 0;
    }

    /* Bar Chart */
    .chart-legend {
      display: flex;
      gap: 0.9rem;
      font-size: 0.8rem;
      color: var(--text-muted);
    }

    .legend-item {
      display: inline-flex;
      align-items: center;
      gap: 0.35rem;
      font-weight: 600;
    }

    .legend-swatch {
      display: inline-block;
      width: 10px;
      height: 10px;
      border-radius: 3px;
    }

    .swatch-granted {
      background: var(--success);
    }

    .swatch-denied {
      background: var(--hot-rose);
    }

    .bar-chart {
      display: grid;
      grid-template-columns: repeat(7, 1fr);
      gap: 0.65rem;
      align-items: end;
      height: 210px;
      padding: 0.5rem 0.25rem 0;
    }

    .bar-col {
      display: flex;
      flex-direction: column;
      align-items: center;
      height: 100%;
    }

    .bar-total {
      height: 18px;
      font-size: 0.74rem;
      font-weight: 700;
    }

    .bar-track {
      flex: 1;
      width: 100%;
      display: flex;
      align-items: flex-end;
      justify-content: center;
      border-bottom: 1px solid var(--border);
      padding-bottom: 2px;
      background: linear-gradient(
        to top,
        rgba(125, 134, 156, 0.06) 1px,
        transparent 1px
      );
      background-size: 100% 34px;
    }

    .bar-pair {
      display: flex;
      align-items: flex-end;
      gap: 4px;
      height: 100%;
      width: 72%;
      max-width: 44px;
      justify-content: center;
    }

    .bar-fill {
      width: 48%;
      min-height: 0;
      border-radius: 5px 5px 0 0;
      transition: height 0.35s ease;
    }

    .bar-granted {
      background: linear-gradient(180deg, #1ea8a6 0%, var(--success) 100%);
    }

    .bar-denied {
      background: linear-gradient(180deg, #e11d74 0%, var(--hot-rose) 100%);
    }

    .bar-label {
      margin-top: 0.4rem;
      font-size: 0.76rem;
      font-weight: 600;
      color: var(--text-muted);
    }

    /* Donut Chart */
    .donut-layout {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 1rem;
      padding-top: 0.25rem;
    }

    .donut-svg {
      width: 148px;
      height: 148px;
    }

    .donut-bg,
    .donut-denied,
    .donut-granted {
      fill: none;
      stroke-width: 12;
      transform: rotate(-90deg);
      transform-origin: 60px 60px;
    }

    .donut-bg {
      stroke: rgba(125, 134, 156, 0.16);
    }

    .donut-denied {
      stroke: var(--hot-rose);
      opacity: 0.85;
    }

    .donut-granted {
      stroke: var(--success);
      stroke-linecap: round;
      transition: stroke-dashoffset 0.45s ease;
    }

    .donut-pct {
      font-size: 20px;
      font-weight: 800;
      fill: var(--space-indigo);
    }

    .donut-sub {
      font-size: 9px;
      font-weight: 700;
      letter-spacing: 0.08em;
      fill: var(--lavender-grey);
    }

    .donut-stats {
      width: 100%;
      display: flex;
      flex-direction: column;
      gap: 0.45rem;
    }

    .donut-stat-row {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      font-size: 0.88rem;
      padding: 0.35rem 0.65rem;
      border-radius: 8px;
      background: var(--surface-subtle);
    }

    .donut-stat-row strong {
      margin-left: auto;
    }

    /* Progress bars */
    .reason-bars,
    .dc-occ-list {
      display: flex;
      flex-direction: column;
      gap: 0.85rem;
    }

    .reason-header,
    .dc-occ-top,
    .dc-occ-meta {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.5rem;
    }

    .reason-header {
      font-size: 0.86rem;
      margin-bottom: 0.3rem;
    }

    .reason-text {
      color: var(--space-indigo);
      font-weight: 500;
    }

    .dc-occ-top {
      margin-bottom: 0.4rem;
    }

    .dc-occ-meta {
      font-size: 0.8rem;
      margin-top: 0.3rem;
    }

    @media (max-width: 1020px) {
      .analytics-grid,
      .ops-grid {
        grid-template-columns: 1fr;
      }
    }
  `,
})
export class DashboardComponent implements OnInit {
  private readonly api = inject(DatacenterApiService);
  readonly auth = inject(AuthService);

  readonly donutCircumference = 2 * Math.PI * 46;

  readonly loading = signal(false);
  readonly errorMessage = signal<string | null>(null);
  readonly actionMessage = signal<string | null>(null);
  readonly busyActionId = signal<string | null>(null);

  readonly datacenters = signal<Datacenter[]>([]);
  readonly serverRooms = signal<ServerRoom[]>([]);
  readonly companies = signal<Company[]>([]);
  readonly badgeowners = signal<BadgeOwner[]>([]);
  readonly logs = signal<AccessLog[]>([]);
  readonly analytics = signal<ScannerAnalytics | null>(null);

  readonly activeBadgeCount = computed(
    () => this.badgeowners().filter((b) => b.badge?.effective_status === 'ACTIVE').length
  );

  readonly blockedBadgeCount = computed(
    () =>
      this.badgeowners().filter((b) => b.badge && b.badge.effective_status !== 'ACTIVE').length
  );

  readonly assignedRoomCount = computed(
    () => this.serverRooms().filter((r) => r.company_id !== null).length
  );

  readonly overallOccupancyRate = computed(() => {
    const total = this.serverRooms().length;
    if (total === 0) return 0;
    return Math.round((this.assignedRoomCount() / total) * 100);
  });

  readonly suspiciousAlerts = computed(() => this.analytics()?.suspicious_alerts ?? []);
  readonly expiringBadges = computed(() => this.analytics()?.expiring_badges ?? []);
  readonly alertCount = computed(() => this.suspiciousAlerts().length);
  readonly expiringCount = computed(() => this.expiringBadges().length);

  readonly maxDailyValue = computed(() => {
    const days = this.analytics()?.daily_activity ?? [];
    const peak = days.reduce((max, d) => Math.max(max, d.granted, d.denied), 0);
    return Math.max(peak, 1);
  });

  readonly maxDenialReasonCount = computed(() => {
    const reasons = this.analytics()?.top_denial_reasons ?? [];
    const peak = reasons.reduce((max, r) => Math.max(max, r.count), 0);
    return Math.max(peak, 1);
  });

  readonly grantedDashOffset = computed(() => {
    const totals = this.analytics()?.totals;
    if (!totals || totals.total_scans === 0) {
      return this.donutCircumference;
    }
    const ratio = totals.granted_scans / totals.total_scans;
    return this.donutCircumference * (1 - ratio);
  });

  barHeightPercent(value: number): number {
    if (value <= 0) return 0;
    return Math.max(10, Math.round((value / this.maxDailyValue()) * 100));
  }

  reasonWidthPercent(count: number): number {
    return Math.max(8, Math.round((count / this.maxDenialReasonCount()) * 100));
  }

  async ngOnInit(): Promise<void> {
    await this.loadDashboard();
  }

  async loadDashboard(): Promise<void> {
    this.loading.set(true);
    this.errorMessage.set(null);

    try {
      const [datacenters, serverRooms, companies, badgeowners, logs, analytics] = await Promise.all([
        this.api.getDatacenters(),
        this.api.getServerRooms(),
        this.api.getCompanies(),
        this.api.getBadgeOwners(),
        this.api.getAccessLogs(15),
        this.api.getScannerAnalytics(),
      ]);

      this.datacenters.set(datacenters);
      this.serverRooms.set(serverRooms);
      this.companies.set(companies);
      this.badgeowners.set(badgeowners);
      this.logs.set(logs);
      this.analytics.set(analytics);
    } catch (err) {
      this.errorMessage.set(
        err instanceof ApiError ? err.message : 'Kon dashboardgegevens niet laden.'
      );
    } finally {
      this.loading.set(false);
    }
  }

  async quickRevokeBadge(alert: SuspiciousAlert): Promise<void> {
    if (!alert.badgeowner_id) return;
    if (
      !confirm(
        `NOODSTOP: Badge ${alert.badge_code} (${alert.owner_name ?? 'onbekend'}) direct intrekken (REVOKED)?`
      )
    ) {
      return;
    }

    this.busyActionId.set(`revoke-${alert.badgeowner_id}`);
    this.errorMessage.set(null);
    this.actionMessage.set(null);

    try {
      await this.api.updateBadgeOwner(alert.badgeowner_id, { status: 'REVOKED' });
      this.actionMessage.set(
        `Badge ${alert.badge_code} is per direct ingetrokken (REVOKED).`
      );
      await this.loadDashboard();
    } catch (err) {
      this.errorMessage.set(
        err instanceof ApiError ? err.message : 'Kon badge niet intrekken.'
      );
    } finally {
      this.busyActionId.set(null);
    }
  }

  async quickExtendBadge(item: ExpiringBadge): Promise<void> {
    this.busyActionId.set(`extend-${item.badgeowner_id}`);
    this.errorMessage.set(null);
    this.actionMessage.set(null);

    try {
      const baseMs = Math.max(Date.now(), Date.parse(item.valid_until));
      const nextValidUntil = new Date(baseMs + 30 * 24 * 60 * 60 * 1000).toISOString();

      await this.api.updateBadgeOwner(item.badgeowner_id, {
        badge_type: 'TEMPORARY',
        valid_until: nextValidUntil,
      });
      this.actionMessage.set(
        `Tijdelijke badge ${item.badge_code} (${item.first_name} ${item.last_name}) is met 30 dagen verlengd.`
      );
      await this.loadDashboard();
    } catch (err) {
      this.errorMessage.set(
        err instanceof ApiError ? err.message : 'Kon badge niet verlengen.'
      );
    } finally {
      this.busyActionId.set(null);
    }
  }
}
