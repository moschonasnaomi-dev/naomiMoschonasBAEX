/**
 * Admin Audit Trail-pagina (`/audit`, voor `SUPERADMIN` en `SECURITY`).
 *
 * Toont een strikt read-only overzicht van alle beheermutaties (wie maakte een badge aan,
 * wie voerde een Noodstop/intrekking of verlenging uit, wie wees serverruimtes of accounts toe)
 * inclusief server-side filters, paginatie en UTF-8 CSV compliance-export.
 */
import { DatePipe } from '@angular/common';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  AuditAction,
  AuditEntityType,
  AuditLog,
  AuditLogFilters,
  UserRole,
} from '../../core/models';
import { ApiError } from '../../core/services/api.service';
import { DatacenterApiService } from '../../core/services/datacenter-api.service';
import { UiFeedbackService } from '../../core/services/ui-feedback.service';
import { triggerCsvDownload } from '../../core/utils/csv.util';

@Component({
  selector: 'app-audit',
  imports: [FormsModule, DatePipe],
  templateUrl: './audit.component.html',
  styleUrl: './audit.component.css',
})
export class AuditComponent implements OnInit {
  private readonly api = inject(DatacenterApiService);
  private readonly ui = inject(UiFeedbackService);

  readonly logs = signal<AuditLog[]>([]);
  readonly totalLogs = signal(0);

  // Server-side filters & paginatie
  readonly filterSearch = signal('');
  readonly filterAction = signal<AuditAction | ''>('');
  readonly filterEntityType = signal<AuditEntityType | ''>('');
  readonly filterActorRole = signal<UserRole | 'SYSTEM' | ''>('');
  readonly filterFrom = signal('');
  readonly filterTo = signal('');
  readonly pageSize = signal(15);
  readonly currentPage = signal(1);

  readonly loading = signal(false);
  readonly exporting = signal(false);
  readonly errorMessage = signal<string | null>(null);

  // Afgeleide paginatie- en filterstatus via Angular computed() signals
  readonly hasActiveFilters = computed(() =>
    Boolean(
      this.filterSearch().trim() ||
        this.filterAction() ||
        this.filterEntityType() ||
        this.filterActorRole() ||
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
    await this.loadLogs();
  }

  /** Stelt het query-object samen voor zowel `GET /api/audit-logs` als `/api/audit-logs/export`. */
  private buildFilters(): AuditLogFilters {
    return {
      limit: this.pageSize(),
      offset: (this.currentPage() - 1) * this.pageSize(),
      action: this.filterAction(),
      entity_type: this.filterEntityType(),
      actor_role: this.filterActorRole(),
      search: this.filterSearch().trim() || undefined,
      from: this.filterFrom() || undefined,
      to: this.filterTo() || undefined,
    };
  }

  /** Haalt de huidige gefilterde pagina van het auditlogboek op bij de backend. */
  async loadLogs(): Promise<void> {
    this.loading.set(true);
    this.errorMessage.set(null);

    try {
      const page = await this.api.getAuditLogsPage(this.buildFilters());
      this.logs.set(page.logs);
      this.totalLogs.set(page.total);
    } catch (err) {
      this.errorMessage.set(
        err instanceof ApiError ? err.message : 'Kon audit-trail niet laden.'
      );
    } finally {
      this.loading.set(false);
    }
  }

  /** Past gewijzigde filters toe en springt altijd terug naar pagina 1 zodat geen lege pagina ontstaat. */
  async applyFilters(): Promise<void> {
    this.currentPage.set(1);
    await this.loadLogs();
  }

  async resetFilters(): Promise<void> {
    this.filterSearch.set('');
    this.filterAction.set('');
    this.filterEntityType.set('');
    this.filterActorRole.set('');
    this.filterFrom.set('');
    this.filterTo.set('');
    this.currentPage.set(1);
    await this.loadLogs();
  }

  async goToPage(page: number): Promise<void> {
    const clamped = Math.min(Math.max(1, page), this.totalPages());
    if (clamped === this.currentPage()) return;
    this.currentPage.set(clamped);
    await this.loadLogs();
  }

  async changePageSize(nextSize: number): Promise<void> {
    this.pageSize.set(nextSize);
    this.currentPage.set(1);
    await this.loadLogs();
  }

  /** Vraagt de gefilterde CSV compliance-export op (zonder paginatie) en start de browser-download. */
  async exportCsv(): Promise<void> {
    this.exporting.set(true);
    this.errorMessage.set(null);
    try {
      const { content, filename } = await this.api.exportAuditLogsCsv(this.buildFilters());
      const fallbackName = `audit-trail-${new Date().toISOString().slice(0, 10)}.csv`;
      triggerCsvDownload(content, filename || fallbackName);
      this.ui.success(`Audit Trail CSV-rapport gedownload (${this.totalLogs()} regels).`);
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'CSV-export mislukt.';
      this.errorMessage.set(msg);
      this.ui.error(msg);
    } finally {
      this.exporting.set(false);
    }
  }

  /** Vertaalt technische backend-actiecodes (zoals `REVOKE_BADGE`) naar leesbare Nederlandse labels. */
  actionLabel(action: AuditAction): string {
    const labels: Record<AuditAction, string> = {
      CREATE: 'Aangemaakt',
      UPDATE: 'Gewijzigd',
      DELETE: 'Verwijderd',
      REVOKE_BADGE: 'Badge ingetrokken',
      EXTEND_BADGE: 'Badge verlengd',
      ASSIGN_ROOMS: 'Ruimtes gewijzigd',
      UPDATE_PROFILE: 'Profiel gewijzigd',
    };
    return labels[action] ?? action;
  }

  /** Kiest een semantische kleurklasse: rood voor destructieve acties, groen voor aanmaken/verlengen. */
  actionBadgeClass(action: AuditAction): string {
    if (action === 'REVOKE_BADGE' || action === 'DELETE') return 'badge badge-denied';
    if (action === 'CREATE' || action === 'EXTEND_BADGE') return 'badge badge-granted';
    return 'badge badge-info';
  }

  /** Vertaalt technische entiteitstypes (zoals `SERVER_ROOM`) naar leesbare kolomlabels. */
  entityLabel(entityType: AuditEntityType): string {
    const labels: Record<AuditEntityType, string> = {
      BADGEOWNER: 'Badgeowner',
      USER: 'Gebruiker',
      COMPANY: 'Company',
      DATACENTER: 'Datacenter',
      HALL: 'Zaal',
      SERVER_ROOM: 'Serverruimte',
      PROFILE: 'Profiel',
    };
    return labels[entityType] ?? entityType;
  }
}
