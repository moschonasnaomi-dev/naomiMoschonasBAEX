import { DatePipe } from '@angular/common';
import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AccessLog, ScannerVerifyResult, ServerRoom } from '../../core/models';
import { ApiError } from '../../core/services/api.service';
import { AuthService } from '../../core/services/auth.service';
import { DatacenterApiService } from '../../core/services/datacenter-api.service';

@Component({
  selector: 'app-scanner',
  imports: [FormsModule, DatePipe],
  template: `
    <div class="page-header">
      <div>
        <h1>{{ auth.hasRole('SUPERADMIN') ? 'Entry Point Scanner Simulator' : 'Toegangslogs' }}</h1>
        <p class="page-subtitle">
          @if (auth.hasRole('SUPERADMIN')) {
            Test live het backend-endpoint <span class="mono">POST /api/scanners/verify</span> voor elke badge en serverruimte.
          } @else {
            Alleen-lezen overzicht van recente badge-scans aan de serverruimtes.
          }
        </p>
      </div>
      <button type="button" class="btn btn-secondary" (click)="loadData()" [disabled]="loading()">
        {{ loading() ? 'Laden...' : 'Logs vernieuwen' }}
      </button>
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

    <div class="card">
      <h2 class="card-title" style="margin-bottom: 1rem;">Recente Toegangslogs</h2>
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
                <td colspan="6" class="muted">Nog geen toegangslogs aanwezig.</td>
              </tr>
            }
          </tbody>
        </table>
      </div>
    </div>
  `,
  styles: `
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
      background: #f0fdf4;
      border-color: #22c55e;
      color: #14532d;
    }

    .verdict-denied {
      background: #fef2f2;
      border-color: #ef4444;
      color: #7f1d1d;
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
      padding: 0.2rem 0.55rem;
      border-radius: 6px;
      background: rgba(15, 23, 42, 0.08);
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
  `,
})
export class ScannerComponent implements OnInit {
  private readonly api = inject(DatacenterApiService);
  readonly auth = inject(AuthService);

  readonly badgeCode = signal('BDG-CC-1001');
  readonly serverRoomCode = signal('AMS1-HA-SR01');

  readonly serverRooms = signal<ServerRoom[]>([]);
  readonly logs = signal<AccessLog[]>([]);
  readonly lastResult = signal<ScannerVerifyResult | null>(null);

  readonly loading = signal(false);
  readonly scanning = signal(false);
  readonly errorMessage = signal<string | null>(null);

  async ngOnInit(): Promise<void> {
    await this.loadData();
  }

  async loadData(): Promise<void> {
    this.loading.set(true);
    this.errorMessage.set(null);

    try {
      const logsPromise = this.api.getAccessLogs(30);
      if (this.auth.hasRole('SUPERADMIN')) {
        const [rooms, logs] = await Promise.all([this.api.getServerRooms(), logsPromise]);
        this.serverRooms.set(rooms);
        this.logs.set(logs);
      } else {
        this.logs.set(await logsPromise);
      }
    } catch (err) {
      this.errorMessage.set(err instanceof ApiError ? err.message : 'Laden mislukt.');
    } finally {
      this.loading.set(false);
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
      this.logs.set(await this.api.getAccessLogs(30));
    } catch (err) {
      if (err instanceof ApiError && err.payload && typeof err.payload === 'object' && 'granted' in err.payload) {
        this.lastResult.set(err.payload as ScannerVerifyResult);
        this.logs.set(await this.api.getAccessLogs(30));
      } else {
        this.errorMessage.set(err instanceof ApiError ? err.message : 'Scan mislukt.');
      }
    } finally {
      this.scanning.set(false);
    }
  }
}
