/**
 * Unit-tests voor `AuditComponent` (Vitest + Angular TestBed).
 *
 * Mockt `DatacenterApiService` zodat de component volledig los van de backend wordt getest op:
 * - Initialisatie & paginatieberekening (`totalPages`, `pageStart`, `pageEnd`)
 * - Server-side filteraanroepen en automatisch terugkeren naar pagina 1 bij filterwijziging/reset
 * - Mapping van audit-acties en entiteiten naar Nederlandse labels en badge-kleuren
 */
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuditLog } from '../../core/models';
import { DatacenterApiService } from '../../core/services/datacenter-api.service';
import { AuditComponent } from './audit.component';

const MOCK_AUDIT_LOGS: AuditLog[] = [
  {
    id: 1,
    actor_id: 1,
    actor_email: 'superadmin@datacenter.local',
    actor_role: 'SUPERADMIN',
    actor_name: 'Elena Vos',
    action: 'REVOKE_BADGE',
    entity_type: 'BADGEOWNER',
    entity_id: 11,
    entity_label: 'BDG-FS-2002',
    summary: 'Badge BDG-FS-2002 ingetrokken (REVOKED).',
    metadata: { previous_status: 'ACTIVE', new_status: 'REVOKED' },
    created_at: '2026-12-09T10:00:00.000Z',
  },
  {
    id: 2,
    actor_id: 4,
    actor_email: 'client.cloudcore@datacenter.local',
    actor_role: 'CLIENT',
    actor_name: 'Daan van Dijk',
    action: 'CREATE',
    entity_type: 'BADGEOWNER',
    entity_id: 8,
    entity_label: 'BDG-CC-1002',
    summary: 'Tijdelijke badge BDG-CC-1002 aangemaakt.',
    metadata: null,
    created_at: '2026-12-08T09:00:00.000Z',
  },
];

describe('AuditComponent', () => {
  let component: AuditComponent;
  let getAuditLogsPageMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    getAuditLogsPageMock = vi.fn().mockResolvedValue({
      logs: MOCK_AUDIT_LOGS,
      total: 32,
      limit: 15,
      offset: 0,
    });

    TestBed.configureTestingModule({
      imports: [AuditComponent],
      providers: [
        {
          provide: DatacenterApiService,
          useValue: {
            getAuditLogsPage: getAuditLogsPageMock,
            exportAuditLogsCsv: vi.fn().mockResolvedValue({
              content: '\uFEFFAudit ID\r\n1',
              filename: 'audit-trail.csv',
            }),
          },
        },
      ],
    });

    const fixture = TestBed.createComponent(AuditComponent);
    component = fixture.componentInstance;
  });

  it('laadt audit-logs en berekent paginatie-overzicht correct', async () => {
    await component.ngOnInit();

    expect(component.logs().length).toBe(2);
    expect(component.totalLogs()).toBe(32);
    expect(component.totalPages()).toBe(3);
    expect(component.pageStart()).toBe(1);
    expect(component.pageEnd()).toBe(15);
  });

  it('stuurt server-side filters mee en reset naar pagina 1 bij wijziging of wissen', async () => {
    await component.ngOnInit();
    await component.goToPage(2);
    expect(component.currentPage()).toBe(2);

    component.filterAction.set('REVOKE_BADGE');
    component.filterEntityType.set('BADGEOWNER');
    component.filterSearch.set('BDG-FS-2002');
    await component.applyFilters();

    expect(component.currentPage()).toBe(1);
    expect(component.hasActiveFilters()).toBe(true);
    expect(getAuditLogsPageMock).toHaveBeenLastCalledWith(
      expect.objectContaining({
        offset: 0,
        action: 'REVOKE_BADGE',
        entity_type: 'BADGEOWNER',
        search: 'BDG-FS-2002',
      })
    );

    await component.resetFilters();
    expect(component.hasActiveFilters()).toBe(false);
    expect(component.filterAction()).toBe('');
    expect(component.filterSearch()).toBe('');
  });

  it('koppelt de juiste labels en statuskleuren aan audit-acties', () => {
    expect(component.actionBadgeClass('REVOKE_BADGE')).toBe('badge badge-denied');
    expect(component.actionBadgeClass('DELETE')).toBe('badge badge-denied');
    expect(component.actionBadgeClass('CREATE')).toBe('badge badge-granted');
    expect(component.actionBadgeClass('EXTEND_BADGE')).toBe('badge badge-granted');
    expect(component.actionBadgeClass('ASSIGN_ROOMS')).toBe('badge badge-info');
    expect(component.actionLabel('REVOKE_BADGE')).toBe('Badge ingetrokken');
    expect(component.entityLabel('SERVER_ROOM')).toBe('Serverruimte');
  });
});
