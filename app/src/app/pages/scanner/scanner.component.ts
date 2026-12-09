import { DatePipe } from '@angular/common';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  AccessLog,
  AccessLogFilters,
  ScannerVerifyResult,
  ServerRoom,
} from '../../core/models';
import { ApiError } from '../../core/services/api.service';
import { AuthService } from '../../core/services/auth.service';
import { DatacenterApiService } from '../../core/services/datacenter-api.service';
import { UiFeedbackService } from '../../core/services/ui-feedback.service';
import { triggerCsvDownload } from '../../core/utils/csv.util';

@Component({
  selector: 'app-scanner',
  imports: [FormsModule, DatePipe],
  template: `
    <div class="page-header">
      <div>
        <h1>{{ auth.hasRole('SUPERADMIN') ? 'Entry Point Scanner Simulator' : 'Toegangslogs & Compliance' }}</h1>
        <p class="page-subtitle">
          @if (auth.hasRole('SUPERADMIN')) {
            Test live <span class="mono">POST /api/scanners/verify</span>, filter toegangslogs en exporteer compliance-rapporten.
          } @else {
            Alleen-lezen overzicht van badge-scans met geavanceerde filters en CSV compliance-export.
          }
        </p>
      </div>
      <div class="header-actions">
        <button
          type="button"
          class="btn btn-secondary"
          (click)="exportCsv()"
          [disabled]="exporting() || totalLogs() === 0"
        >
          {{ exporting() ? 'Exporteren...' : 'Exporteer CSV' }}
        </button>
        <button type="button" class="btn btn-secondary" (click)="loadData()" [disabled]="loading()">
          {{ loading() ? 'Laden...' : 'Logs vernieuwen' }}
        </button>
      </div>
    </div>

    @if (errorMessage()) {
      <div class="alert alert-error">{{ errorMessage() }}</div>
    }

    @if (auth.hasRole('SUPERADMIN')) {
      <div class="card">
        <h2 class="card-title" style="margin-bottom: 1rem;">Badge scannen aan serverruimte</h2>

        <form (ngSubmit)="runScan()">
          <div class="form-grid">
            <div class="form-group">
              <label for="badgeCode">Badge-code *</label>
              <input
                id="badgeCode"
                name="badgeCode"
                class="form-control mono"
                required
                placeholder="BDG-CC-1001"
                [ngModel]="badgeCode()"
                (ngModelChange)="badgeCode.set($event)"
              />
            </div>

            <div class="form-group">
              <label for="roomCode">Serverruimte-code *</label>
              @if (serverRooms().length > 0) {
                <select
                  id="roomCode"
                  name="roomCode"
                  class="form-control"
                  required
                  [ngModel]="serverRoomCode()"
                  (ngModelChange)="serverRoomCode.set($event)"
                >
                  <option value="" disabled>Kies een serverruimte...</option>
                  @for (room of serverRooms(); track room.id) {
                    <option [value]="room.code">
                      {{ room.code }} — {{ room.name }} ({{ room.datacenter_code }} / {{ room.hall_name }})
                    </option>
                  }
                </select>
              } @else {
                <input
                  id="roomCode"
                  name="roomCode"
                  class="form-control mono"
                  required
                  placeholder="AMS1-HA-SR01"
                  [ngModel]="serverRoomCode()"
                  (ngModelChange)="serverRoomCode.set($event)"
                />
              }
            </div>
          </div>

          <div class="preset-bar">
            <span class="muted" style="font-weight: 600;">Snelle testscenario's:</span>
            <button
              type="button"
              class="btn btn-secondary btn-sm"
              (click)="setScenario('BDG-CC-1001', 'AMS1-HA-SR01')"
            >
              Actief + Toegang (OK)
            </button>
            <button
              type="button"
              class="btn btn-secondary btn-sm"
              (click)="setScenario('BDG-CC-1001', 'AMS1-HB-SR01')"
            >
              Actief + Niet toegewezen
            </button>
            <button
              type="button"
              class="btn btn-secondary btn-sm"
              (click)="setScenario('BDG-CC-1002', 'AMS1-HA-SR01')"
            >
              Tijdelijk Geldig (OK)
            </button>
            <button
              type="button"
              class="btn btn-secondary btn-sm"
              (click)="setScenario('BDG-CC-1003', 'AMS1-HB-SR01')"
            >
              Tijdelijk Verlopen
            </button>
            <button
              type="button"
              class="btn btn-secondary btn-sm"
              (click)="setScenario('BDG-FS-2002', 'BRU1-HA-SR02')"
            >
              Ingetrokken (REVOKED)
            </button>
          </div>

          <div class="form-actions">
            <button type="submit" class="btn btn-primary" [disabled]="scanning()">
              {{ scanning() ? 'Verifiëren...' : 'Scan uitvoeren' }}
            </button>
          </div>
        </form>

        @if (lastResult(); as result) {
          <div
            class="scan-verdict"
            [class.verdict-granted]="result.granted"
            [class.verdict-denied]="!result.granted"
          >
            <div class="verdict-header">
              <span class="verdict-title">
                {{ result.granted ? 'TOEGANG VERLEEND' : 'TOEGANG GEWEIGERD' }}
              </span>
              <span class="mono verdict-code">{{ result.code }}</span>
            </div>
            <p class="verdict-reason">{{ result.reason }}</p>

            <div class="verdict-details">
              @if (result.badgeowner; as owner) {
                <div>
                  <strong>Badgeowner:</strong> {{ owner.first_name }} {{ owner.last_name }}
                  ({{ owner.company_name }})
                </div>
              }
              @if (result.badge; as badge) {
                <div>
                  <strong>Badge:</strong> <span class="mono">{{ badge.badge_code }}</span> —
                  {{ badge.badge_type }} ({{ badge.effective_status }})
                </div>
              }
              @if (result.server_room; as room) {
                <div>
                  <strong>Locatie:</strong> {{ room.datacenter_name }} → {{ room.hall_name }} →
                  <span class="mono">{{ room.code }}</span> ({{ room.name }})
                </div>
              }
            </div>
          </div>
        }
      </div>
    }

    <!-- TOEGANGSLOGS MET FILTERS, PAGINATIE & CSV EXPORT -->
    <div class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">Toegangslogs</h2>
          <span class="muted">
            {{ totalLogs() }} {{ totalLogs() === 1 ? 'resultaat' : 'resultaten' }} gevonden
            @if (hasActiveFilters()) {
              (gefilterd)
            }
          </span>
        </div>
        <div class="header-actions">
          @if (hasActiveFilters()) {
            <button type="button" class="btn btn-secondary btn-sm" (click)="resetFilters()">
              Filters wissen
            </button>
          }
          <button
            type="button"
            class="btn btn-primary btn-sm"
            (click)="exportCsv()"
            [disabled]="exporting() || totalLogs() === 0"
          >
            {{ exporting() ? 'Exporteren...' : 'Exporteer gefilterde CSV' }}
          </button>
        </div>
      </div>

      <form class="log-filter-grid" (ngSubmit)="applyFilters()">
        <div class="form-group">
          <label for="logSearch">Zoeken (naam, bedrijf, reden)</label>
          <input
            id="logSearch"
            name="logSearch"
            class="form-control"
            placeholder="Bijv. verlopen, CloudCore..."
            [ngModel]="filterSearch()"
            (ngModelChange)="filterSearch.set($event)"
          />
        </div>

        <div class="form-group">
          <label for="logBadgeCode">Badge-code</label>
          <input
            id="logBadgeCode"
            name="logBadgeCode"
            class="form-control mono"
            placeholder="Bijv. BDG-CC-1001"
            [ngModel]="filterBadgeCode()"
            (ngModelChange)="filterBadgeCode.set($event)"
          />
        </div>

        <div class="form-group">
          <label for="logGranted">Resultaat</label>
          <select
            id="logGranted"
            name="logGranted"
            class="form-control"
            [ngModel]="filterGranted()"
            (ngModelChange)="filterGranted.set($event); applyFilters()"
          >
            <option value="">Alle resultaten</option>
            <option value="true">Alleen verleend</option>
            <option value="false">Alleen geweigerd</option>
          </select>
        </div>

        @if (serverRooms().length > 0) {
          <div class="form-group">
            <label for="logRoom">Serverruimte</label>
            <select
              id="logRoom"
              name="logRoom"
              class="form-control"
              [ngModel]="filterRoomId()"
              (ngModelChange)="filterRoomId.set($event); applyFilters()"
            >
              <option value="">Alle serverruimtes</option>
              @for (room of serverRooms(); track room.id) {
                <option [value]="room.id">{{ room.code }} — {{ room.name }}</option>
              }
            </select>
          </div>
        }

        <div class="form-group">
          <label for="logFrom">Vanaf datum</label>
          <input
            id="logFrom"
            name="logFrom"
            type="date"
            class="form-control"
            [ngModel]="filterFrom()"
            (ngModelChange)="filterFrom.set($event); applyFilters()"
          />
        </div>

        <div class="form-group">
          <label for="logTo">Tot en met datum</label>
          <input
            id="logTo"
            name="logTo"
            type="date"
            class="form-control"
            [ngModel]="filterTo()"
            (ngModelChange)="filterTo.set($event); applyFilters()"
          />
        </div>

        <div class="form-group filter-submit-col">
          <button type="submit" class="btn btn-secondary" [disabled]="loading()">
            Zoeken
          </button>
        </div>
      </form>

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
                    <span class="mono"><strong>{{ log.server_room_code }}</strong></span>
                    <div class="muted">{{ log.datacenter_code }} / {{ log.hall_name }}</div>
                  } @else {
                    <span class="muted">Onbekend</span>
                  }
                </td>
                <td>
                  <span
                    class="badge"
                    [class.badge-granted]="log.granted"
                    [class.badge-denied]="!log.granted"
                  >
                    {{ log.granted ? 'VERLEEND' : 'GEWEIGERD' }}
                  </span>
                </td>
                <td>{{ log.reason }}</td>
              </tr>
            } @empty {
              <tr>
                <td colspan="6" class="muted">
                  Geen toegangslogs gevonden voor de gekozen filters.
                </td>
              </tr>
            }
          </tbody>
        </table>
      </div>

      <!-- PAGINATIE -->
      <div class="pagination-bar">
        <div class="muted">
          @if (totalLogs() > 0) {
            Toont {{ pageStart() }}–{{ pageEnd() }} van {{ totalLogs() }} logs
          } @else {
            0 logs
          }
        </div>

        <div class="pagination-controls">
          <label class="page-size-label muted">
            Per pagina:
            <select
              class="form-control page-size-select"
              [ngModel]="pageSize()"
              (ngModelChange)="changePageSize(+$event)"
            >
              <option [ngValue]="15">15</option>
              <option [ngValue]="30">30</option>
              <option [ngValue]="50">50</option>
            </select>
          </label>

          <button
            type="button"
            class="btn btn-secondary btn-sm"
            [disabled]="currentPage() <= 1 || loading()"
            (click)="goToPage(currentPage() - 1)"
          >
            Vorige
          </button>
          <span class="page-indicator">
            Pagina {{ currentPage() }} / {{ totalPages() }}
          </span>
          <button
            type="button"
            class="btn btn-secondary btn-sm"
            [disabled]="currentPage() >= totalPages() || loading()"
            (click)="goToPage(currentPage() + 1)"
          >
            Volgende
          </button>
        </div>
      </div>
    </div>
  `,
  styles: `
    .header-actions {
      display: flex;
      flex-wrap: wrap;
      gap: 0.55rem;
      align-items: center;
    }

    .preset-bar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.5rem;
      margin-top: 1rem;
    }

    .scan-verdict {
      margin-top: 1.5rem;
      padding: 1.25rem;
      border-radius: 10px;
      border: 2px solid transparent;
    }

    .verdict-granted {
      background: var(--verdict-granted-bg);
      border-color: var(--verdict-granted-border);
      color: var(--verdict-granted-text);
    }

    .verdict-denied {
      background: var(--verdict-denied-bg);
      border-color: var(--verdict-denied-border);
      color: var(--verdict-denied-text);
    }

    .verdict-header {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 0.5rem;
      margin-bottom: 0.5rem;
    }

    .verdict-title {
      font-size: 1.2rem;
      font-weight: 800;
      letter-spacing: 0.03em;
    }

    .verdict-code {
      padding: 0.2rem 0.6rem;
      border-radius: 7px;
      background: var(--badge-info-bg);
      color: var(--badge-info-text);
      font-weight: 700;
    }

    .verdict-reason {
      font-size: 1rem;
      font-weight: 600;
      margin-bottom: 0.75rem;
    }

    .verdict-details {
      display: grid;
      gap: 0.25rem;
      font-size: 0.9rem;
    }

    .log-filter-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(175px, 1fr));
      gap: 0.75rem;
      align-items: end;
      margin-bottom: 1rem;
      padding: 0.95rem;
      border-radius: 10px;
      background: var(--surface-subtle);
      border: 1px solid var(--border);
    }

    .filter-submit-col {
      justify-content: flex-end;
    }

    .pagination-bar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem;
      margin-top: 1rem;
      padding-top: 0.85rem;
      border-top: 1px solid var(--border);
    }

    .pagination-controls {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.55rem;
    }

    .page-size-label {
      display: inline-flex;
      align-items: center;
      gap: 0.4rem;
      margin-right: 0.4rem;
    }

    .page-size-select {
      width: auto;
      padding: 0.3rem 0.5rem;
      font-size: 0.82rem;
    }

    .page-indicator {
      font-size: 0.84rem;
      font-weight: 600;
      color: var(--text-strong);
      padding: 0 0.35rem;
    }
  `,
})
export class ScannerComponent implements OnInit {
  private readonly api = inject(DatacenterApiService);
  private readonly ui = inject(UiFeedbackService);
  readonly auth = inject(AuthService);

  readonly badgeCode = signal('BDG-CC-1001');
  readonly serverRoomCode = signal('AMS1-HA-SR01');

  readonly serverRooms = signal<ServerRoom[]>([]);
  readonly logs = signal<AccessLog[]>([]);
  readonly totalLogs = signal(0);
  readonly lastResult = signal<ScannerVerifyResult | null>(null);

  // Filters & paginatie
  readonly filterSearch = signal('');
  readonly filterBadgeCode = signal('');
  readonly filterGranted = signal<'' | 'true' | 'false'>('');
  readonly filterRoomId = signal('');
  readonly filterFrom = signal('');
  readonly filterTo = signal('');
  readonly pageSize = signal(15);
  readonly currentPage = signal(1);

  readonly loading = signal(false);
  readonly scanning = signal(false);
  readonly exporting = signal(false);
  readonly errorMessage = signal<string | null>(null);

  readonly hasActiveFilters = computed(
    () =>
      Boolean(
        this.filterSearch().trim() ||
          this.filterBadgeCode().trim() ||
          this.filterGranted() ||
          this.filterRoomId() ||
          this.filterFrom() ||
          this.filterTo()
      )
  );

  readonly totalPages = computed(() =>
    Math.max(1, Math.ceil(this.totalLogs() / this.pageSize()))
  );

  readonly pageStart = computed(() => {
    if (this.totalLogs() === 0) return 0;
    return (this.currentPage() - 1) * this.pageSize() + 1;
  });

  readonly pageEnd = computed(() =>
    Math.min(this.totalLogs(), this.currentPage() * this.pageSize())
  );

  async ngOnInit(): Promise<void> {
    await this.loadData();
  }

  private buildFilters(): AccessLogFilters {
    return {
      limit: this.pageSize(),
      offset: (this.currentPage() - 1) * this.pageSize(),
      granted: this.filterGranted(),
      badge_code: this.filterBadgeCode().trim() || undefined,
      server_room_id: this.filterRoomId() ? Number(this.filterRoomId()) : null,
      search: this.filterSearch().trim() || undefined,
      from: this.filterFrom() || undefined,
      to: this.filterTo() || undefined,
    };
  }

  async loadData(): Promise<void> {
    this.loading.set(true);
    this.errorMessage.set(null);

    try {
      const logsPromise = this.api.getAccessLogsPage(this.buildFilters());
      if (this.auth.hasRole('SUPERADMIN') && this.serverRooms().length === 0) {
        const [rooms, page] = await Promise.all([this.api.getServerRooms(), logsPromise]);
        this.serverRooms.set(rooms);
        this.logs.set(page.logs);
        this.totalLogs.set(page.total);
      } else {
        const page = await logsPromise;
        this.logs.set(page.logs);
        this.totalLogs.set(page.total);
      }
    } catch (err) {
      this.errorMessage.set(err instanceof ApiError ? err.message : 'Laden mislukt.');
    } finally {
      this.loading.set(false);
    }
  }

  async applyFilters(): Promise<void> {
    this.currentPage.set(1);
    await this.loadData();
  }

  async resetFilters(): Promise<void> {
    this.filterSearch.set('');
    this.filterBadgeCode.set('');
    this.filterGranted.set('');
    this.filterRoomId.set('');
    this.filterFrom.set('');
    this.filterTo.set('');
    this.currentPage.set(1);
    await this.loadData();
  }

  async changePageSize(size: number): Promise<void> {
    this.pageSize.set(size);
    this.currentPage.set(1);
    await this.loadData();
  }

  async goToPage(page: number): Promise<void> {
    const clamped = Math.max(1, Math.min(page, this.totalPages()));
    this.currentPage.set(clamped);
    await this.loadData();
  }

  async exportCsv(): Promise<void> {
    this.exporting.set(true);
    this.errorMessage.set(null);

    try {
      const { content, filename } = await this.api.exportAccessLogsCsv(this.buildFilters());
      const dateStamp = new Date().toISOString().slice(0, 10);
      triggerCsvDownload(content, filename ?? `toegangslogs-${dateStamp}.csv`);
      this.ui.success('CSV compliance-rapport is gedownload.');
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'CSV-export mislukt.';
      this.errorMessage.set(msg);
      this.ui.error(msg);
    } finally {
      this.exporting.set(false);
    }
  }

  setScenario(badgeCode: string, roomCode: string): void {
    this.badgeCode.set(badgeCode);
    this.serverRoomCode.set(roomCode);
  }

  async runScan(): Promise<void> {
    if (!this.auth.hasRole('SUPERADMIN')) {
      return;
    }

    this.scanning.set(true);
    this.errorMessage.set(null);

    try {
      const result = await this.api.verifyScanner({
        badge_code: this.badgeCode().trim(),
        server_room_code: this.serverRoomCode().trim(),
      });
      this.lastResult.set(result);
      this.currentPage.set(1);
      const page = await this.api.getAccessLogsPage(this.buildFilters());
      this.logs.set(page.logs);
      this.totalLogs.set(page.total);
    } catch (err) {
      if (
        err instanceof ApiError &&
        err.payload &&
        typeof err.payload === 'object' &&
        'granted' in err.payload
      ) {
        this.lastResult.set(err.payload as ScannerVerifyResult);
        this.currentPage.set(1);
        const page = await this.api.getAccessLogsPage(this.buildFilters());
        this.logs.set(page.logs);
        this.totalLogs.set(page.total);
      } else {
        this.errorMessage.set(err instanceof ApiError ? err.message : 'Scan mislukt.');
      }
    } finally {
      this.scanning.set(false);
    }
  }
}
