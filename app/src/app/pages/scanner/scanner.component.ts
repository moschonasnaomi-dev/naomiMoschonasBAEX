/**
 * Entry Point Scanner & Toegangslogs (`/scanner`, voor `SUPERADMIN` en `SECURITY`).
 *
 * - `SUPERADMIN`: kan live badge-scans simuleren tegen `POST /api/scanners/verify` (inclusief
 *   snelkeuze-scenario's voor o.a. geldig, verlopen, ingetrokken en ander bedrijf) én de logs
 *   server-side filteren, pagineren en als CSV compliance-rapport exporteren.
 * - `SECURITY`: ziet uitsluitend het read-only logboek met server-side filters, paginatie en CSV-export.
 */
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
  templateUrl: './scanner.component.html',
  styleUrl: './scanner.component.css',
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

  /** Stelt het filter- en paginatie-object samen voor `GET /api/scanners/logs` en `/logs/export`. */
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

  /** Vraagt de gefilterde CSV compliance-export op bij de backend en start de browser-download. */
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

  /**
   * Simuleert een fysieke deurscan via `POST /api/scanners/verify` (uitsluitend SUPERADMIN).
   * Ook een geweigerde scan of 404 (`ROOM_NOT_FOUND`) levert een gestructureerde `ScannerVerifyResult`
   * op én schrijft direct een nieuwe regel in het auditlogboek, dat we daarna meteen verversen.
   */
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
