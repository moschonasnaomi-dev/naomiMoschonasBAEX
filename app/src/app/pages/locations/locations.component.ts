import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Company, Datacenter, Hall, ServerRoom } from '../../core/models';
import { ApiError } from '../../core/services/api.service';
import { AuthService } from '../../core/services/auth.service';
import { DatacenterApiService } from '../../core/services/datacenter-api.service';

type LocationTab = 'datacenters' | 'halls' | 'rooms';

@Component({
  selector: 'app-locations',
  imports: [FormsModule],
  template: `
    <div class="page-header">
      <div>
        <h1>{{ isClient() ? 'Mijn Serverruimtes' : 'Locaties & Serverruimtes' }}</h1>
        <p class="page-subtitle">
          @if (isSuperadmin()) {
            Beheer datacenters, zalen en serverruimtes en wijs serverruimtes toe aan companies.
          } @else if (isClient()) {
            Overzicht van de serverruimtes van {{ auth.currentUser()?.company_name }} verspreid over zalen en datacenters.
          } @else {
            Overzicht van alle datacenters, zalen en serverruimtes (alleen-lezen voor NOC Admin).
          }
        </p>
      </div>
      <button type="button" class="btn btn-secondary" (click)="loadAll()" [disabled]="loading()">
        {{ loading() ? 'Laden...' : 'Vernieuwen' }}
      </button>
    </div>

    @if (errorMessage()) {
      <div class="alert alert-error">{{ errorMessage() }}</div>
    }
    @if (successMessage()) {
      <div class="alert alert-success">{{ successMessage() }}</div>
    }

    @if (!isClient()) {
      <div class="tabs">
        <button
          type="button"
          class="tab-btn"
          [class.active]="activeTab() === 'rooms'"
          (click)="activeTab.set('rooms')"
        >
          Serverruimtes ({{ serverRooms().length }})
        </button>
        <button
          type="button"
          class="tab-btn"
          [class.active]="activeTab() === 'halls'"
          (click)="activeTab.set('halls')"
        >
          Zalen ({{ halls().length }})
        </button>
        <button
          type="button"
          class="tab-btn"
          [class.active]="activeTab() === 'datacenters'"
          (click)="activeTab.set('datacenters')"
        >
          Datacenters ({{ datacenters().length }})
        </button>
      </div>
    }

    <!-- SERVERRUIMTES -->
    @if (activeTab() === 'rooms' || isClient()) {
      @if (isSuperadmin()) {
        <div class="card">
          <h2 class="card-title" style="margin-bottom: 1rem;">
            {{ editingRoomId() ? 'Serverruimte bewerken' : 'Nieuwe serverruimte toevoegen' }}
          </h2>
          <form (ngSubmit)="saveRoom()">
            <div class="form-grid">
              <div class="form-group">
                <label>Zaal *</label>
                <select
                  name="roomHallId"
                  class="form-control"
                  required
                  [ngModel]="roomForm().hall_id"
                  (ngModelChange)="patchRoomForm({ hall_id: +$event })"
                >
                  <option [ngValue]="0" disabled>Kies een zaal...</option>
                  @for (h of halls(); track h.id) {
                    <option [ngValue]="h.id">
                      {{ h.datacenter_code }} — {{ h.name }} ({{ h.code }})
                    </option>
                  }
                </select>
              </div>
              <div class="form-group">
                <label>Code *</label>
                <input
                  name="roomCode"
                  class="form-control"
                  required
                  placeholder="AMS1-HA-SR03"
                  [ngModel]="roomForm().code"
                  (ngModelChange)="patchRoomForm({ code: $event })"
                />
              </div>
              <div class="form-group">
                <label>Naam *</label>
                <input
                  name="roomName"
                  class="form-control"
                  required
                  placeholder="Klant Cage A3"
                  [ngModel]="roomForm().name"
                  (ngModelChange)="patchRoomForm({ name: $event })"
                />
              </div>
              <div class="form-group">
                <label>Toegewezen Company</label>
                <select
                  name="roomCompanyId"
                  class="form-control"
                  [ngModel]="roomForm().company_id ?? ''"
                  (ngModelChange)="patchRoomForm({ company_id: $event === '' ? null : +$event })"
                >
                  <option value="">-- Niet toegewezen --</option>
                  @for (c of companies(); track c.id) {
                    <option [value]="c.id">{{ c.name }}</option>
                  }
                </select>
              </div>
              <div class="form-group">
                <label>Omschrijving</label>
                <input
                  name="roomDesc"
                  class="form-control"
                  [ngModel]="roomForm().description"
                  (ngModelChange)="patchRoomForm({ description: $event })"
                />
              </div>
            </div>
            <div class="form-actions">
              <button type="submit" class="btn btn-primary">
                {{ editingRoomId() ? 'Wijzigingen opslaan' : 'Serverruimte aanmaken' }}
              </button>
              @if (editingRoomId()) {
                <button type="button" class="btn btn-secondary" (click)="resetRoomForm()">
                  Annuleren
                </button>
              }
            </div>
          </form>
        </div>
      }

      <div class="card">
        <div class="table-wrapper">
          <table class="data-table">
            <thead>
              <tr>
                <th>Code</th>
                <th>Naam</th>
                <th>Datacenter</th>
                <th>Zaal</th>
                <th>Company</th>
                @if (isSuperadmin()) {
                  <th>Acties</th>
                }
              </tr>
            </thead>
            <tbody>
              @for (room of serverRooms(); track room.id) {
                <tr>
                  <td class="mono"><strong>{{ room.code }}</strong></td>
                  <td>
                    <div>{{ room.name }}</div>
                    @if (room.description) {
                      <div class="muted">{{ room.description }}</div>
                    }
                  </td>
                  <td>{{ room.datacenter_name }} ({{ room.datacenter_city }})</td>
                  <td>{{ room.hall_name }} <span class="muted">({{ room.hall_code }})</span></td>
                  <td>
                    @if (room.company_name) {
                      <span class="badge badge-info">{{ room.company_name }}</span>
                    } @else {
                      <span class="badge badge-neutral">Vrij</span>
                    }
                  </td>
                  @if (isSuperadmin()) {
                    <td class="actions-cell">
                      <button type="button" class="btn btn-secondary btn-sm" (click)="editRoom(room)">
                        Bewerken
                      </button>
                      <button type="button" class="btn btn-danger btn-sm" (click)="deleteRoom(room)">
                        Verwijderen
                      </button>
                    </td>
                  }
                </tr>
              } @empty {
                <tr>
                  <td [attr.colspan]="isSuperadmin() ? 6 : 5" class="muted">Geen serverruimtes gevonden.</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      </div>
    }

    <!-- ZALEN -->
    @if (!isClient() && activeTab() === 'halls') {
      @if (isSuperadmin()) {
        <div class="card">
          <h2 class="card-title" style="margin-bottom: 1rem;">
            {{ editingHallId() ? 'Zaal bewerken' : 'Nieuwe zaal toevoegen' }}
          </h2>
          <form (ngSubmit)="saveHall()">
            <div class="form-grid">
              <div class="form-group">
                <label>Datacenter *</label>
                <select
                  name="hallDcId"
                  class="form-control"
                  required
                  [ngModel]="hallForm().datacenter_id"
                  (ngModelChange)="patchHallForm({ datacenter_id: +$event })"
                >
                  <option [ngValue]="0" disabled>Kies een datacenter...</option>
                  @for (dc of datacenters(); track dc.id) {
                    <option [ngValue]="dc.id">{{ dc.code }} — {{ dc.name }}</option>
                  }
                </select>
              </div>
              <div class="form-group">
                <label>Zaalcode *</label>
                <input
                  name="hallCode"
                  class="form-control"
                  required
                  placeholder="AMS1-HC"
                  [ngModel]="hallForm().code"
                  (ngModelChange)="patchHallForm({ code: $event })"
                />
              </div>
              <div class="form-group">
                <label>Naam *</label>
                <input
                  name="hallName"
                  class="form-control"
                  required
                  placeholder="Zaal C"
                  [ngModel]="hallForm().name"
                  (ngModelChange)="patchHallForm({ name: $event })"
                />
              </div>
              <div class="form-group">
                <label>Verdieping</label>
                <input
                  name="hallFloor"
                  class="form-control"
                  placeholder="Verdieping 3"
                  [ngModel]="hallForm().floor"
                  (ngModelChange)="patchHallForm({ floor: $event })"
                />
              </div>
            </div>
            <div class="form-actions">
              <button type="submit" class="btn btn-primary">
                {{ editingHallId() ? 'Wijzigingen opslaan' : 'Zaal aanmaken' }}
              </button>
              @if (editingHallId()) {
                <button type="button" class="btn btn-secondary" (click)="resetHallForm()">
                  Annuleren
                </button>
              }
            </div>
          </form>
        </div>
      }

      <div class="card">
        <div class="table-wrapper">
          <table class="data-table">
            <thead>
              <tr>
                <th>Code</th>
                <th>Naam</th>
                <th>Datacenter</th>
                <th>Verdieping</th>
                <th>Serverruimtes</th>
                @if (isSuperadmin()) {
                  <th>Acties</th>
                }
              </tr>
            </thead>
            <tbody>
              @for (hall of halls(); track hall.id) {
                <tr>
                  <td class="mono"><strong>{{ hall.code }}</strong></td>
                  <td>{{ hall.name }}</td>
                  <td>{{ hall.datacenter_name }} ({{ hall.datacenter_code }})</td>
                  <td>{{ hall.floor || '—' }}</td>
                  <td>{{ hall.server_room_count ?? 0 }}</td>
                  @if (isSuperadmin()) {
                    <td class="actions-cell">
                      <button type="button" class="btn btn-secondary btn-sm" (click)="editHall(hall)">
                        Bewerken
                      </button>
                      <button type="button" class="btn btn-danger btn-sm" (click)="deleteHall(hall)">
                        Verwijderen
                      </button>
                    </td>
                  }
                </tr>
              }
            </tbody>
          </table>
        </div>
      </div>
    }

    <!-- DATACENTERS -->
    @if (!isClient() && activeTab() === 'datacenters') {
      @if (isSuperadmin()) {
        <div class="card">
          <h2 class="card-title" style="margin-bottom: 1rem;">
            {{ editingDcId() ? 'Datacenter bewerken' : 'Nieuw datacenter toevoegen' }}
          </h2>
          <form (ngSubmit)="saveDatacenter()">
            <div class="form-grid">
              <div class="form-group">
                <label>Code *</label>
                <input
                  name="dcCode"
                  class="form-control"
                  required
                  placeholder="DC-RTM-01"
                  [ngModel]="dcForm().code"
                  (ngModelChange)="patchDcForm({ code: $event })"
                />
              </div>
              <div class="form-group">
                <label>Naam *</label>
                <input
                  name="dcName"
                  class="form-control"
                  required
                  placeholder="Rotterdam West DC"
                  [ngModel]="dcForm().name"
                  (ngModelChange)="patchDcForm({ name: $event })"
                />
              </div>
              <div class="form-group">
                <label>Stad *</label>
                <input
                  name="dcCity"
                  class="form-control"
                  required
                  [ngModel]="dcForm().city"
                  (ngModelChange)="patchDcForm({ city: $event })"
                />
              </div>
              <div class="form-group">
                <label>Land *</label>
                <input
                  name="dcCountry"
                  class="form-control"
                  required
                  [ngModel]="dcForm().country"
                  (ngModelChange)="patchDcForm({ country: $event })"
                />
              </div>
              <div class="form-group">
                <label>Adres *</label>
                <input
                  name="dcAddress"
                  class="form-control"
                  required
                  [ngModel]="dcForm().address"
                  (ngModelChange)="patchDcForm({ address: $event })"
                />
              </div>
            </div>
            <div class="form-actions">
              <button type="submit" class="btn btn-primary">
                {{ editingDcId() ? 'Wijzigingen opslaan' : 'Datacenter aanmaken' }}
              </button>
              @if (editingDcId()) {
                <button type="button" class="btn btn-secondary" (click)="resetDcForm()">
                  Annuleren
                </button>
              }
            </div>
          </form>
        </div>
      }

      <div class="card">
        <div class="table-wrapper">
          <table class="data-table">
            <thead>
              <tr>
                <th>Code</th>
                <th>Naam</th>
                <th>Locatie</th>
                <th>Adres</th>
                <th>Zalen</th>
                <th>Ruimtes</th>
                @if (isSuperadmin()) {
                  <th>Acties</th>
                }
              </tr>
            </thead>
            <tbody>
              @for (dc of datacenters(); track dc.id) {
                <tr>
                  <td class="mono"><strong>{{ dc.code }}</strong></td>
                  <td>{{ dc.name }}</td>
                  <td>{{ dc.city }}, {{ dc.country }}</td>
                  <td>{{ dc.address }}</td>
                  <td>{{ dc.hall_count ?? 0 }}</td>
                  <td>{{ dc.server_room_count ?? 0 }}</td>
                  @if (isSuperadmin()) {
                    <td class="actions-cell">
                      <button type="button" class="btn btn-secondary btn-sm" (click)="editDatacenter(dc)">
                        Bewerken
                      </button>
                      <button type="button" class="btn btn-danger btn-sm" (click)="deleteDatacenter(dc)">
                        Verwijderen
                      </button>
                    </td>
                  }
                </tr>
              }
            </tbody>
          </table>
        </div>
      </div>
    }
  `,
})
export class LocationsComponent implements OnInit {
  private readonly api = inject(DatacenterApiService);
  readonly auth = inject(AuthService);

  readonly isSuperadmin = computed(() => this.auth.role() === 'SUPERADMIN');
  readonly isClient = computed(() => this.auth.role() === 'CLIENT');

  readonly activeTab = signal<LocationTab>('rooms');
  readonly loading = signal(false);
  readonly errorMessage = signal<string | null>(null);
  readonly successMessage = signal<string | null>(null);

  readonly datacenters = signal<Datacenter[]>([]);
  readonly halls = signal<Hall[]>([]);
  readonly serverRooms = signal<ServerRoom[]>([]);
  readonly companies = signal<Company[]>([]);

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
    this.successMessage.set(null);
    try {
      const id = this.editingDcId();
      if (id) {
        await this.api.updateDatacenter(id, this.dcForm());
        this.successMessage.set('Datacenter bijgewerkt.');
      } else {
        await this.api.createDatacenter(this.dcForm());
        this.successMessage.set('Datacenter aangemaakt.');
      }
      this.resetDcForm();
      await this.loadAll();
    } catch (err) {
      this.errorMessage.set(err instanceof ApiError ? err.message : 'Opslaan mislukt.');
    }
  }

  async deleteDatacenter(dc: Datacenter): Promise<void> {
    if (!confirm(`Datacenter "${dc.name}" en alle bijbehorende zalen/serverruimtes verwijderen?`)) {
      return;
    }
    this.errorMessage.set(null);
    this.successMessage.set(null);
    try {
      await this.api.deleteDatacenter(dc.id);
      this.successMessage.set('Datacenter verwijderd.');
      await this.loadAll();
    } catch (err) {
      this.errorMessage.set(err instanceof ApiError ? err.message : 'Verwijderen mislukt.');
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
    this.successMessage.set(null);
    try {
      const form = this.hallForm();
      const id = this.editingHallId();
      const payload = { ...form, floor: form.floor.trim() || null };
      if (id) {
        await this.api.updateHall(id, payload);
        this.successMessage.set('Zaal bijgewerkt.');
      } else {
        await this.api.createHall(payload);
        this.successMessage.set('Zaal aangemaakt.');
      }
      this.resetHallForm();
      await this.loadAll();
    } catch (err) {
      this.errorMessage.set(err instanceof ApiError ? err.message : 'Opslaan mislukt.');
    }
  }

  async deleteHall(hall: Hall): Promise<void> {
    if (!confirm(`Zaal "${hall.name}" (${hall.code}) en onderliggende ruimtes verwijderen?`)) {
      return;
    }
    this.errorMessage.set(null);
    this.successMessage.set(null);
    try {
      await this.api.deleteHall(hall.id);
      this.successMessage.set('Zaal verwijderd.');
      await this.loadAll();
    } catch (err) {
      this.errorMessage.set(err instanceof ApiError ? err.message : 'Verwijderen mislukt.');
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
    this.successMessage.set(null);
    try {
      const form = this.roomForm();
      const payload = { ...form, description: form.description.trim() || null };
      const id = this.editingRoomId();
      if (id) {
        await this.api.updateServerRoom(id, payload);
        this.successMessage.set('Serverruimte bijgewerkt.');
      } else {
        await this.api.createServerRoom(payload);
        this.successMessage.set('Serverruimte aangemaakt.');
      }
      this.resetRoomForm();
      await this.loadAll();
    } catch (err) {
      this.errorMessage.set(err instanceof ApiError ? err.message : 'Opslaan mislukt.');
    }
  }

  async deleteRoom(room: ServerRoom): Promise<void> {
    if (!confirm(`Serverruimte "${room.code}" verwijderen?`)) {
      return;
    }
    this.errorMessage.set(null);
    this.successMessage.set(null);
    try {
      await this.api.deleteServerRoom(room.id);
      this.successMessage.set('Serverruimte verwijderd.');
      await this.loadAll();
    } catch (err) {
      this.errorMessage.set(err instanceof ApiError ? err.message : 'Verwijderen mislukt.');
    }
  }
}
