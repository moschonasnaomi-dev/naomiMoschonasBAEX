/**
 * Datacenter Plattegrond & Locatiebeheer (`/locations`, voor `SUPERADMIN` en `CLIENT`).
 *
 * - `SUPERADMIN`: ziet de visuele plattegrond én beheertabbladen met volledige CRUD voor
 *   Datacenters -> Zalen -> Serverruimtes (inclusief toewijzing van een ruimte aan een bedrijf).
 * - `CLIENT`: ziet uitsluitend de visuele plattegrond van de eigen toegewezen serverruimtes.
 * - Klikken op een serverruimte (cage) opent een inspectiemodal via `GET /api/server-rooms/:id/badges`
 *   met alle badges die toegang hebben tot die ruimte (ondersteunt sluiten via `Escape`).
 */
import { DatePipe } from '@angular/common';
import { Component, HostListener, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  Company,
  Datacenter,
  Hall,
  ServerRoom,
  ServerRoomBadgeAccess,
} from '../../core/models';
import { ApiError } from '../../core/services/api.service';
import { AuthService } from '../../core/services/auth.service';
import { DatacenterApiService } from '../../core/services/datacenter-api.service';
import { UiFeedbackService } from '../../core/services/ui-feedback.service';

type LocationTab = 'floorplan' | 'rooms' | 'halls' | 'datacenters';

interface FloorplanHallGroup {
  hall_id: number;
  hall_code: string;
  hall_name: string;
  hall_floor: string | null;
  rooms: ServerRoom[];
}

interface FloorplanDatacenterGroup {
  datacenter_id: number;
  datacenter_code: string;
  datacenter_name: string;
  datacenter_city: string;
  total_rooms: number;
  assigned_rooms: number;
  occupancy_rate: number;
  halls: FloorplanHallGroup[];
}

@Component({
  selector: 'app-locations',
  imports: [FormsModule, DatePipe],
  templateUrl: './locations.component.html',
  styleUrl: './locations.component.css',
})
export class LocationsComponent implements OnInit {
  private readonly api = inject(DatacenterApiService);
  private readonly ui = inject(UiFeedbackService);
  readonly auth = inject(AuthService);

  readonly isSuperadmin = computed(() => this.auth.role() === 'SUPERADMIN');
  readonly isClient = computed(() => this.auth.role() === 'CLIENT');

  readonly activeTab = signal<LocationTab>('floorplan');
  readonly loading = signal(false);
  readonly errorMessage = signal<string | null>(null);

  readonly datacenters = signal<Datacenter[]>([]);
  readonly halls = signal<Hall[]>([]);
  readonly serverRooms = signal<ServerRoom[]>([]);
  readonly companies = signal<Company[]>([]);

  // Floorplan filters
  readonly floorplanSearch = signal('');
  readonly floorplanDcFilter = signal('ALL');
  readonly floorplanStatusFilter = signal<'ALL' | 'ASSIGNED' | 'FREE'>('ALL');

  // Inspect modal
  readonly inspectedRoom = signal<ServerRoom | null>(null);
  readonly inspectedBadges = signal<ServerRoomBadgeAccess[]>([]);
  readonly inspectLoading = signal(false);
  readonly inspectError = signal<string | null>(null);

  /**
   * Groepeert de platte lijst serverruimtes reactief (`computed`) in een 3-laags hiërarchie:
   * Datacenter -> Zaal -> Serverruimtes, inclusief live zoek-, datacenter- en bezettingsfilters.
   */
  readonly floorplanGroups = computed<FloorplanDatacenterGroup[]>(() => {
    const term = this.floorplanSearch().trim().toLowerCase();
    const dcFilter = this.floorplanDcFilter();
    const statusFilter = this.floorplanStatusFilter();

    const matchesRoom = (room: ServerRoom): boolean => {
      if (dcFilter !== 'ALL' && String(room.datacenter_id) !== dcFilter) {
        return false;
      }
      if (statusFilter === 'ASSIGNED' && room.company_id === null) {
        return false;
      }
      if (statusFilter === 'FREE' && room.company_id !== null) {
        return false;
      }
      if (term) {
        const haystack = [
          room.code,
          room.name,
          room.description ?? '',
          room.company_name ?? '',
          room.hall_code ?? '',
          room.hall_name ?? '',
          room.datacenter_code ?? '',
          room.datacenter_name ?? '',
          room.datacenter_city ?? '',
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(term)) {
          return false;
        }
      }
      return true;
    };

    const filteredRooms = this.serverRooms().filter(matchesRoom);
    const dcMap = new Map<number, FloorplanDatacenterGroup>();

    const ensureDc = (
      id: number,
      code: string,
      name: string,
      city: string
    ): FloorplanDatacenterGroup => {
      let group = dcMap.get(id);
      if (!group) {
        group = {
          datacenter_id: id,
          datacenter_code: code,
          datacenter_name: name,
          datacenter_city: city,
          total_rooms: 0,
          assigned_rooms: 0,
          occupancy_rate: 0,
          halls: [],
        };
        dcMap.set(id, group);
      }
      return group;
    };

    // Voor Superadmin zonder filters: toon ook lege datacenters/zalen zodat de structuur zichtbaar blijft
    const includeEmptyStructure =
      this.isSuperadmin() && !term && statusFilter === 'ALL';

    if (includeEmptyStructure) {
      for (const dc of this.datacenters()) {
        if (dcFilter !== 'ALL' && String(dc.id) !== dcFilter) continue;
        ensureDc(dc.id, dc.code, dc.name, dc.city);
      }
      for (const hall of this.halls()) {
        if (dcFilter !== 'ALL' && String(hall.datacenter_id) !== dcFilter) continue;
        const dcGroup = ensureDc(
          hall.datacenter_id,
          hall.datacenter_code ?? '',
          hall.datacenter_name ?? '',
          hall.datacenter_city ?? ''
        );
        if (!dcGroup.halls.some((h) => h.hall_id === hall.id)) {
          dcGroup.halls.push({
            hall_id: hall.id,
            hall_code: hall.code,
            hall_name: hall.name,
            hall_floor: hall.floor,
            rooms: [],
          });
        }
      }
    }

    for (const room of filteredRooms) {
      const dcId = room.datacenter_id ?? 0;
      const dcGroup = ensureDc(
        dcId,
        room.datacenter_code ?? 'DC',
        room.datacenter_name ?? 'Datacenter',
        room.datacenter_city ?? ''
      );

      let hallGroup = dcGroup.halls.find((h) => h.hall_id === room.hall_id);
      if (!hallGroup) {
        hallGroup = {
          hall_id: room.hall_id,
          hall_code: room.hall_code ?? '',
          hall_name: room.hall_name ?? 'Zaal',
          hall_floor: room.hall_floor ?? null,
          rooms: [],
        };
        dcGroup.halls.push(hallGroup);
      }

      hallGroup.rooms.push(room);
      dcGroup.total_rooms += 1;
      if (room.company_id !== null) {
        dcGroup.assigned_rooms += 1;
      }
    }

    return Array.from(dcMap.values())
      .map((dc) => ({
        ...dc,
        occupancy_rate:
          dc.total_rooms > 0 ? Math.round((dc.assigned_rooms / dc.total_rooms) * 100) : 0,
        halls: dc.halls.sort((a, b) => a.hall_code.localeCompare(b.hall_code)),
      }))
      .sort((a, b) => a.datacenter_code.localeCompare(b.datacenter_code));
  });

  // Form states
  readonly editingDcId = signal<number | null>(null);
  readonly dcForm = signal({ name: '', code: '', city: '', country: '', address: '' });

  readonly editingHallId = signal<number | null>(null);
  readonly hallForm = signal({ datacenter_id: 0, name: '', code: '', floor: '' });

  readonly editingRoomId = signal<number | null>(null);
  readonly roomForm = signal<{
    hall_id: number;
    company_id: number | null;
    name: string;
    code: string;
    description: string;
  }>({ hall_id: 0, company_id: null, name: '', code: '', description: '' });

  async ngOnInit(): Promise<void> {
    await this.loadAll();
  }

  // Toegankelijkheid: sluit de cage-inspectiemodal op Escape (tenzij een globale confirm-modal openstaat)
  @HostListener('document:keydown.escape')
  onEscapeKey(): void {
    if (this.ui.confirmDialog()) {
      return;
    }
    if (this.inspectedRoom()) {
      this.closeInspectModal();
    }
  }

  /** Laadt voor CLIENT alleen de eigen serverruimtes, en voor SUPERADMIN de hele locatiehiërarchie. */
  async loadAll(): Promise<void> {
    this.loading.set(true);
    this.errorMessage.set(null);
    try {
      if (this.isClient()) {
        const rooms = await this.api.getServerRooms();
        this.serverRooms.set(rooms);
      } else {
        const [dcs, halls, rooms, companies] = await Promise.all([
          this.api.getDatacenters(),
          this.api.getHalls(),
          this.api.getServerRooms(),
          this.api.getCompanies(),
        ]);
        this.datacenters.set(dcs);
        this.halls.set(halls);
        this.serverRooms.set(rooms);
        this.companies.set(companies);
      }
    } catch (err) {
      this.errorMessage.set(err instanceof ApiError ? err.message : 'Laden mislukt.');
    } finally {
      this.loading.set(false);
    }
  }

  /** Opent de cage-inspectiemodal en haalt live alle gekoppelde badges voor deze ruimte op. */
  async inspectRoom(room: ServerRoom): Promise<void> {
    this.inspectedRoom.set(room);
    this.inspectedBadges.set([]);
    this.inspectError.set(null);
    this.inspectLoading.set(true);

    try {
      const res = await this.api.getServerRoomBadges(room.id);
      this.inspectedRoom.set(res.server_room);
      this.inspectedBadges.set(res.badges);
    } catch (err) {
      this.inspectError.set(
        err instanceof ApiError ? err.message : 'Kon badgetoegang niet laden.'
      );
    } finally {
      this.inspectLoading.set(false);
    }
  }

  closeInspectModal(): void {
    this.inspectedRoom.set(null);
    this.inspectedBadges.set([]);
    this.inspectError.set(null);
  }

  editRoomFromInspect(room: ServerRoom): void {
    this.closeInspectModal();
    this.activeTab.set('rooms');
    this.editRoom(room);
  }

  // Datacenter CRUD
  patchDcForm(patch: Partial<{ name: string; code: string; city: string; country: string; address: string }>): void {
    this.dcForm.update((f) => ({ ...f, ...patch }));
  }

  editDatacenter(dc: Datacenter): void {
    this.editingDcId.set(dc.id);
    this.dcForm.set({
      name: dc.name,
      code: dc.code,
      city: dc.city,
      country: dc.country,
      address: dc.address,
    });
  }

  resetDcForm(): void {
    this.editingDcId.set(null);
    this.dcForm.set({ name: '', code: '', city: '', country: '', address: '' });
  }

  async saveDatacenter(): Promise<void> {
    this.errorMessage.set(null);
    try {
      const id = this.editingDcId();
      if (id) {
        await this.api.updateDatacenter(id, this.dcForm());
        this.ui.success('Datacenter bijgewerkt.');
      } else {
        await this.api.createDatacenter(this.dcForm());
        this.ui.success('Datacenter aangemaakt.');
      }
      this.resetDcForm();
      await this.loadAll();
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Opslaan mislukt.';
      this.errorMessage.set(msg);
      this.ui.error(msg);
    }
  }

  async deleteDatacenter(dc: Datacenter): Promise<void> {
    const confirmed = await this.ui.confirm({
      title: 'Datacenter verwijderen',
      message: `Weet je zeker dat je datacenter "${dc.name}" (${dc.code}) en alle bijbehorende zalen en serverruimtes wilt verwijderen?`,
      confirmText: 'Verwijderen',
      variant: 'danger',
    });
    if (!confirmed) {
      return;
    }
    this.errorMessage.set(null);
    try {
      await this.api.deleteDatacenter(dc.id);
      this.ui.success(`Datacenter "${dc.name}" verwijderd.`);
      await this.loadAll();
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Verwijderen mislukt.';
      this.errorMessage.set(msg);
      this.ui.error(msg);
    }
  }

  // Hall CRUD
  patchHallForm(patch: Partial<{ datacenter_id: number; name: string; code: string; floor: string }>): void {
    this.hallForm.update((f) => ({ ...f, ...patch }));
  }

  editHall(hall: Hall): void {
    this.editingHallId.set(hall.id);
    this.hallForm.set({
      datacenter_id: hall.datacenter_id,
      name: hall.name,
      code: hall.code,
      floor: hall.floor ?? '',
    });
  }

  resetHallForm(): void {
    this.editingHallId.set(null);
    this.hallForm.set({ datacenter_id: 0, name: '', code: '', floor: '' });
  }

  async saveHall(): Promise<void> {
    this.errorMessage.set(null);
    try {
      const form = this.hallForm();
      const id = this.editingHallId();
      const payload = { ...form, floor: form.floor.trim() || null };
      if (id) {
        await this.api.updateHall(id, payload);
        this.ui.success('Zaal bijgewerkt.');
      } else {
        await this.api.createHall(payload);
        this.ui.success('Zaal aangemaakt.');
      }
      this.resetHallForm();
      await this.loadAll();
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Opslaan mislukt.';
      this.errorMessage.set(msg);
      this.ui.error(msg);
    }
  }

  async deleteHall(hall: Hall): Promise<void> {
    const confirmed = await this.ui.confirm({
      title: 'Zaal verwijderen',
      message: `Weet je zeker dat je zaal "${hall.name}" (${hall.code}) en alle onderliggende serverruimtes wilt verwijderen?`,
      confirmText: 'Verwijderen',
      variant: 'danger',
    });
    if (!confirmed) {
      return;
    }
    this.errorMessage.set(null);
    try {
      await this.api.deleteHall(hall.id);
      this.ui.success(`Zaal "${hall.name}" verwijderd.`);
      await this.loadAll();
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Verwijderen mislukt.';
      this.errorMessage.set(msg);
      this.ui.error(msg);
    }
  }

  // ServerRoom CRUD
  patchRoomForm(
    patch: Partial<{
      hall_id: number;
      company_id: number | null;
      name: string;
      code: string;
      description: string;
    }>
  ): void {
    this.roomForm.update((f) => ({ ...f, ...patch }));
  }

  editRoom(room: ServerRoom): void {
    this.editingRoomId.set(room.id);
    this.roomForm.set({
      hall_id: room.hall_id,
      company_id: room.company_id,
      name: room.name,
      code: room.code,
      description: room.description ?? '',
    });
  }

  resetRoomForm(): void {
    this.editingRoomId.set(null);
    this.roomForm.set({ hall_id: 0, company_id: null, name: '', code: '', description: '' });
  }

  async saveRoom(): Promise<void> {
    this.errorMessage.set(null);
    try {
      const form = this.roomForm();
      const payload = { ...form, description: form.description.trim() || null };
      const id = this.editingRoomId();
      if (id) {
        await this.api.updateServerRoom(id, payload);
        this.ui.success('Serverruimte bijgewerkt.');
      } else {
        await this.api.createServerRoom(payload);
        this.ui.success('Serverruimte aangemaakt.');
      }
      this.resetRoomForm();
      await this.loadAll();
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Opslaan mislukt.';
      this.errorMessage.set(msg);
      this.ui.error(msg);
    }
  }

  async deleteRoom(room: ServerRoom): Promise<void> {
    const confirmed = await this.ui.confirm({
      title: 'Serverruimte verwijderen',
      message: `Weet je zeker dat je serverruimte "${room.code}" (${room.name}) wilt verwijderen?`,
      confirmText: 'Verwijderen',
      variant: 'danger',
    });
    if (!confirmed) {
      return;
    }
    this.errorMessage.set(null);
    try {
      await this.api.deleteServerRoom(room.id);
      this.ui.success(`Serverruimte "${room.code}" verwijderd.`);
      await this.loadAll();
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Verwijderen mislukt.';
      this.errorMessage.set(msg);
      this.ui.error(msg);
    }
  }
}
