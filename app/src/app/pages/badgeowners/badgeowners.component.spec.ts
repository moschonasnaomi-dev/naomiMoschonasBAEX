import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BadgeOwner, ServerRoom } from '../../core/models';
import { AuthService } from '../../core/services/auth.service';
import { DatacenterApiService } from '../../core/services/datacenter-api.service';
import { UiFeedbackService } from '../../core/services/ui-feedback.service';
import { BadgeownersComponent } from './badgeowners.component';

const MOCK_OWNERS: BadgeOwner[] = [
  {
    id: 1,
    email: 'jan@cloudcore.example',
    role: 'BADGEOWNER',
    first_name: 'Jan',
    last_name: 'de Vries',
    phone: null,
    company_id: 1,
    company_name: 'CloudCore NV',
    is_active: true,
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
    badge: {
      id: 10,
      badge_code: 'BDG-CC-1001',
      badge_type: 'PERMANENT',
      status: 'ACTIVE',
      effective_status: 'ACTIVE',
      is_expired: false,
      is_not_yet_valid: false,
      valid_from: '2026-01-01T00:00:00.000Z',
      valid_until: null,
      created_by: 1,
      created_at: '2026-01-01T00:00:00.000Z',
      updated_at: '2026-01-01T00:00:00.000Z',
    },
    server_rooms: [],
  },
  {
    id: 2,
    email: 'mark@finsecure.example',
    role: 'BADGEOWNER',
    first_name: 'Mark',
    last_name: 'Jansen',
    phone: null,
    company_id: 2,
    company_name: 'FinSecure BV',
    is_active: true,
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
    badge: {
      id: 11,
      badge_code: 'BDG-FS-2002',
      badge_type: 'PERMANENT',
      status: 'REVOKED',
      effective_status: 'REVOKED',
      is_expired: false,
      is_not_yet_valid: false,
      valid_from: '2026-01-01T00:00:00.000Z',
      valid_until: null,
      created_by: 2,
      created_at: '2026-01-01T00:00:00.000Z',
      updated_at: '2026-01-01T00:00:00.000Z',
    },
    server_rooms: [],
  },
];

const MOCK_ROOMS: ServerRoom[] = [
  { id: 1, hall_id: 1, company_id: 1, name: 'CloudCore Cage 1', code: 'AMS1-HA-SR01', description: null },
  { id: 2, hall_id: 1, company_id: 2, name: 'FinSecure Vault', code: 'AMS1-HA-SR02', description: null },
];

describe('BadgeownersComponent', () => {
  let component: BadgeownersComponent;
  let auth: AuthService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [BadgeownersComponent],
      providers: [
        { provide: Router, useValue: { url: '/badgeowners', navigate: vi.fn() } },
        {
          provide: DatacenterApiService,
          useValue: {
            getBadgeOwners: vi.fn().mockResolvedValue(MOCK_OWNERS),
            getServerRooms: vi.fn().mockResolvedValue(MOCK_ROOMS),
            getCompanies: vi.fn().mockResolvedValue([]),
          },
        },
      ],
    });

    auth = TestBed.inject(AuthService);
    const fixture = TestBed.createComponent(BadgeownersComponent);
    component = fixture.componentInstance;
    component.badgeowners.set(MOCK_OWNERS);
    component.serverRooms.set(MOCK_ROOMS);
  });

  it('filtert badgeowners op zoekterm, status en company', () => {
    expect(component.filteredBadgeOwners().length).toBe(2);

    component.searchTerm.set('bdg-cc-1001');
    expect(component.filteredBadgeOwners().map((b) => b.id)).toEqual([1]);

    component.searchTerm.set('');
    component.statusFilter.set('REVOKED');
    expect(component.filteredBadgeOwners().map((b) => b.id)).toEqual([2]);

    component.statusFilter.set('ALL');
    component.companyFilter.set('1');
    expect(component.filteredBadgeOwners().map((b) => b.id)).toEqual([1]);
  });

  it('houdt SECURITY strikt read-only en beperkt beschikbare serverruimtes tot het eigen bedrijf voor CLIENT', () => {
    auth.currentUser.set({
      id: 3,
      email: 'security@datacenter.local',
      role: 'SECURITY',
      first_name: 'Nadia',
      last_name: 'Sec',
      phone: null,
      company_id: null,
      company_name: null,
    });
    expect(component.isSecurity()).toBe(true);
    expect(component.canManage()).toBe(false);

    auth.currentUser.set({
      id: 4,
      email: 'client@cloudcore.local',
      role: 'CLIENT',
      first_name: 'Daan',
      last_name: 'Client',
      phone: null,
      company_id: 1,
      company_name: 'CloudCore NV',
    });
    expect(component.canManage()).toBe(true);
    expect(component.availableRoomsForForm().map((r) => r.code)).toEqual(['AMS1-HA-SR01']);
  });

  it('sluit geopende modals met Escape, behalve wanneer een bevestigingsmodal voorrang heeft', () => {
    const ui = TestBed.inject(UiFeedbackService);

    component.openCreateModal();
    expect(component.formModalOpen()).toBe(true);

    // Zolang een globale confirm-modal open staat, blijft de onderliggende modal open
    void ui.confirm({ title: 'Test', message: 'Bevestig?' });
    component.onEscapeKey();
    expect(component.formModalOpen()).toBe(true);
    ui.resolveConfirm(false);

    // Zonder confirm-modal sluit Escape de open modal netjes af
    component.onEscapeKey();
    expect(component.formModalOpen()).toBe(false);

    component.openRoomsModal(MOCK_OWNERS[0]);
    expect(component.roomsModalOwner()).not.toBeNull();
    component.onEscapeKey();
    expect(component.roomsModalOwner()).toBeNull();

    component.detailModalOwner.set(MOCK_OWNERS[0]);
    component.onEscapeKey();
    expect(component.detailModalOwner()).toBeNull();
  });

  it('vult valid_from en is_active correct in bij het bewerken van een badgeowner', () => {
    const inactiveOwner: BadgeOwner = {
      ...MOCK_OWNERS[0],
      is_active: false,
      badge: {
        ...MOCK_OWNERS[0].badge!,
        valid_from: '2026-12-20T09:30:00.000Z',
      },
    };

    component.openEditModal(inactiveOwner);
    expect(component.form().is_active).toBe(false);
    expect(component.form().valid_from).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
  });
});
