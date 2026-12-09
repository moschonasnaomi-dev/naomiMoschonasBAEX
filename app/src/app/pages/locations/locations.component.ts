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
  template: `
    <div class="page-header">
      <div>
        <h1>{{ isClient() ? 'Mijn Serverruimtes' : 'Locaties & Serverruimtes' }}</h1>
        <p class="page-subtitle">
          @if (isSuperadmin()) {
            Visuele plattegrond en beheer van datacenters, zalen, serverruimtes en bezetting.
          } @else {
            Visueel overzicht van de serverruimtes van {{ auth.currentUser()?.company_name }} en actieve badge-toegang per cage.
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

    <div class="tabs">
      <button
        type="button"
        class="tab-btn"
        [class.active]="activeTab() === 'floorplan'"
        (click)="activeTab.set('floorplan')"
      >
        Visuele Plattegrond
      </button>
      <button
        type="button"
        class="tab-btn"
        [class.active]="activeTab() === 'rooms'"
        (click)="activeTab.set('rooms')"
      >
        {{ isClient() ? 'Tabeloverzicht' : 'Serverruimtes' }} ({{ serverRooms().length }})
      </button>
      @if (!isClient()) {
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
      }
    </div>

    <!-- VISUELE DATACENTER PLATTEGROND -->
    @if (activeTab() === 'floorplan') {
      <div class="card">
        <div class="filter-bar" style="margin-bottom: 0;">
          <div class="form-group" style="flex: 1;">
            <label>Zoek in plattegrond (cage-code, naam, zaal, bedrijf)</label>
            <input
              class="form-control"
              placeholder="Bijv. AMS1-HA-SR01, CloudCore, Zaal A..."
              [ngModel]="floorplanSearch()"
              (ngModelChange)="floorplanSearch.set($event)"
            />
          </div>

          @if (isSuperadmin()) {
            <div class="form-group">
              <label>Datacenter</label>
              <select
                class="form-control"
                [ngModel]="floorplanDcFilter()"
                (ngModelChange)="floorplanDcFilter.set($event)"
              >
                <option value="ALL">Alle datacenters</option>
                @for (dc of datacenters(); track dc.id) {
                  <option [value]="dc.id">{{ dc.code }} — {{ dc.name }}</option>
                }
              </select>
            </div>
            <div class="form-group">
              <label>Bezetting</label>
              <select
                class="form-control"
                [ngModel]="floorplanStatusFilter()"
                (ngModelChange)="floorplanStatusFilter.set($event)"
              >
                <option value="ALL">Alle cages</option>
                <option value="ASSIGNED">Toegewezen aan bedrijf</option>
                <option value="FREE">Vrij beschikbaar</option>
              </select>
            </div>
          }
        </div>

        <div class="floorplan-legend">
          <span class="legend-chip"><span class="cage-dot cage-dot-assigned"></span> Toegewezen serverruimte</span>
          @if (isSuperadmin()) {
            <span class="legend-chip"><span class="cage-dot cage-dot-free"></span> Vrije serverruimte</span>
          }
          <span class="muted">Klik op een serverruimte (cage) om te zien welke badges toegang hebben.</span>
        </div>
      </div>

      @if (floorplanGroups().length === 0) {
        <div class="card">
          <p class="muted" style="margin: 0;">
            Geen serverruimtes gevonden voor de huidige plattegrondfilters.
          </p>
        </div>
      } @else {
        @for (dc of floorplanGroups(); track dc.datacenter_id) {
          <section class="dc-blueprint card">
            <div class="dc-blueprint-header">
              <div>
                <div class="dc-blueprint-title-row">
                  <span class="dc-code-pill mono">{{ dc.datacenter_code }}</span>
                  <h2>{{ dc.datacenter_name }}</h2>
                  <span class="muted">{{ dc.datacenter_city }}</span>
                </div>
              </div>
              <div class="dc-blueprint-stats">
                @if (isSuperadmin()) {
                  <div class="dc-occ-badge">
                    <span>{{ dc.assigned_rooms }}/{{ dc.total_rooms }} cages bezet</span>
                    <strong>{{ dc.occupancy_rate }}%</strong>
                  </div>
                  <div class="mini-progress">
                    <div class="mini-progress-fill" [style.width.%]="dc.occupancy_rate"></div>
                  </div>
                } @else {
                  <span class="badge badge-info">{{ dc.total_rooms }} serverruimtes</span>
                }
              </div>
            </div>

            <div class="halls-stack">
              @for (hall of dc.halls; track hall.hall_id) {
                <div class="hall-zone">
                  <div class="hall-zone-header">
                    <div class="hall-zone-title">
                      <span class="mono hall-code">{{ hall.hall_code }}</span>
                      <strong>{{ hall.hall_name }}</strong>
                      @if (hall.hall_floor) {
                        <span class="badge badge-neutral">{{ hall.hall_floor }}</span>
                      }
                    </div>
                    <span class="muted">{{ hall.rooms.length }} {{ hall.rooms.length === 1 ? 'cage' : 'cages' }}</span>
                  </div>

                  @if (hall.rooms.length === 0) {
                    <p class="muted" style="margin: 0.4rem 0 0;">Geen serverruimtes in deze zaal.</p>
                  } @else {
                    <div class="cages-grid">
                      @for (room of hall.rooms; track room.id) {
                        <button
                          type="button"
                          class="cage-tile"
                          [class.cage-assigned]="room.company_id !== null"
                          [class.cage-free]="room.company_id === null"
                          (click)="inspectRoom(room)"
                        >
                          <div class="cage-tile-top">
                            <span class="mono cage-code">{{ room.code }}</span>
                            @if (room.company_name) {
                              <span class="badge badge-granted">Bezet</span>
                            } @else {
                              <span class="badge badge-neutral">Vrij</span>
                            }
                          </div>

                          <div class="cage-name">{{ room.name }}</div>

                          @if (room.description) {
                            <div class="cage-desc muted">{{ room.description }}</div>
                          }

                          <div class="cage-footer">
                            @if (room.company_name) {
                              <span class="badge badge-info">{{ room.company_name }}</span>
                            } @else {
                              <span class="muted">Nog geen bedrijf</span>
                            }

                            <span
                              class="badge-counter"
                              [title]="(room.assigned_badge_count ?? 0) + ' totaal gekoppeld, ' + (room.active_badge_count ?? 0) + ' actief'"
                            >
                              <strong>{{ room.active_badge_count ?? 0 }}</strong> actief
                              @if ((room.assigned_badge_count ?? 0) > (room.active_badge_count ?? 0)) {
                                <span class="muted">/ {{ room.assigned_badge_count }}</span>
                              }
                            </span>
                          </div>
                        </button>
                      }
                    </div>
                  }
                </div>
              }
            </div>
          </section>
        }
      }
    }

    <!-- SERVERRUIMTES -->
    @if (activeTab() === 'rooms') {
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
                  [ngModel]="roomForm().company_id"
                  (ngModelChange)="patchRoomForm({ company_id: $event })"
                >
                  <option [ngValue]="null">-- Niet toegewezen --</option>
                  @for (c of companies(); track c.id) {
                    <option [ngValue]="c.id">{{ c.name }}</option>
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
                <th>Actieve Badges</th>
                <th>Acties</th>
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
                  <td>
                    <strong>{{ room.active_badge_count ?? 0 }}</strong>
                    <span class="muted"> / {{ room.assigned_badge_count ?? 0 }} totaal</span>
                  </td>
                  <td class="actions-cell">
                    <button type="button" class="btn btn-secondary btn-sm" (click)="inspectRoom(room)">
                      Toegang bekijken
                    </button>
                    @if (isSuperadmin()) {
                      <button type="button" class="btn btn-secondary btn-sm" (click)="editRoom(room)">
                        Bewerken
                      </button>
                      <button type="button" class="btn btn-danger btn-sm" (click)="deleteRoom(room)">
                        Verwijderen
                      </button>
                    }
                  </td>
                </tr>
              } @empty {
                <tr>
                  <td colspan="7" class="muted">Geen serverruimtes gevonden.</td>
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

    <!-- MODAL: SERVERRUIMTE INSPECTIE (WIE HEEFT TOEGANG?) -->
    @if (inspectedRoom(); as room) {
      <div
        class="modal-backdrop"
        (click)="closeInspectModal()"
        role="dialog"
        aria-modal="true"
        aria-labelledby="inspectRoomModalTitle"
      >
        <div class="modal-card" (click)="$event.stopPropagation()">
          <div class="modal-header">
            <div>
              <h2 id="inspectRoomModalTitle">{{ room.name }}</h2>
              <div class="muted" style="margin-top: 0.2rem;">
                {{ room.datacenter_name }} ({{ room.datacenter_code }}) → {{ room.hall_name }} →
                <span class="mono"><strong>{{ room.code }}</strong></span>
              </div>
            </div>
            <button
              type="button"
              class="btn btn-secondary btn-sm"
              (click)="closeInspectModal()"
              aria-label="Inspectie-modal sluiten"
            >
              Sluiten
            </button>
          </div>

          <div class="inspect-summary">
            <div>
              <div class="muted">Toegewezen Company</div>
              @if (room.company_name) {
                <span class="badge badge-info" style="margin-top: 0.25rem;">{{ room.company_name }}</span>
              } @else {
                <span class="badge badge-neutral" style="margin-top: 0.25rem;">Vrij beschikbaar</span>
              }
            </div>
            <div>
              <div class="muted">Omschrijving</div>
              <div>{{ room.description || 'Geen omschrijving' }}</div>
            </div>
          </div>

          <h3 style="font-size: 0.96rem; margin: 1.1rem 0 0.6rem;">
            Toegewezen Badges ({{ inspectedBadges().length }})
          </h3>

          @if (inspectLoading()) {
            <p class="muted">Toegangsrechten laden...</p>
          } @else if (inspectError()) {
            <div class="alert alert-error">{{ inspectError() }}</div>
          } @else if (inspectedBadges().length === 0) {
            <p class="muted">Er zijn momenteel geen badges gekoppeld aan deze serverruimte.</p>
          } @else {
            <div class="table-wrapper">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>Badgeowner</th>
                    <th>Badge</th>
                    <th>Status</th>
                    <th>Geldigheid</th>
                  </tr>
                </thead>
                <tbody>
                  @for (b of inspectedBadges(); track b.badge_id) {
                    <tr>
                      <td>
                        <strong>{{ b.first_name }} {{ b.last_name }}</strong>
                        <div class="muted">{{ b.email }}</div>
                      </td>
                      <td>
                        <div class="mono"><strong>{{ b.badge_code }}</strong></div>
                        <div class="muted">{{ b.badge_type === 'PERMANENT' ? 'Langdurig' : 'Tijdelijk' }}</div>
                      </td>
                      <td>
                        <span [class]="'badge badge-' + b.effective_status.toLowerCase()">
                          {{ b.effective_status }}
                        </span>
                        @if (!b.is_active) {
                          <div class="muted" style="color: var(--danger);">Account inactief</div>
                        }
                      </td>
                      <td class="muted">
                        @if (b.valid_until) {
                          Tot {{ b.valid_until | date: 'dd-MM-yyyy HH:mm' }}
                        } @else {
                          Onbeperkt
                        }
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }

          @if (isSuperadmin()) {
            <div class="form-actions">
              <button type="button" class="btn btn-primary" (click)="editRoomFromInspect(room)">
                Serverruimte bewerken
              </button>
              <button type="button" class="btn btn-secondary" (click)="closeInspectModal()">
                Sluiten
              </button>
            </div>
          }
        </div>
      </div>
    }
  `,
  styles: `
    .floorplan-legend {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 1rem;
      margin-top: 0.9rem;
      padding-top: 0.85rem;
      border-top: 1px solid var(--border);
      font-size: 0.84rem;
    }

    .legend-chip {
      display: inline-flex;
      align-items: center;
      gap: 0.45rem;
      font-weight: 600;
      color: var(--text-strong);
    }

    .cage-dot {
      width: 11px;
      height: 11px;
      border-radius: 3px;
    }

    .cage-dot-assigned {
      background: var(--success);
    }

    .cage-dot-free {
      background: rgba(125, 134, 156, 0.35);
      border: 1px dashed var(--lavender-grey);
    }

    .dc-blueprint {
      padding: 1.45rem;
    }

    .dc-blueprint-header {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 1rem;
      padding-bottom: 1rem;
      margin-bottom: 1.15rem;
      border-bottom: 1px solid var(--border);
    }

    .dc-blueprint-title-row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.65rem;
    }

    .dc-blueprint-title-row h2 {
      font-size: 1.18rem;
      font-weight: 800;
      margin: 0;
      color: var(--text-strong);
    }

    .dc-code-pill {
      padding: 0.25rem 0.65rem;
      border-radius: 8px;
      background: var(--space-indigo);
      color: var(--frozen-water);
      font-weight: 700;
      font-size: 0.8rem;
    }

    .dc-blueprint-stats {
      min-width: 190px;
    }

    .dc-occ-badge {
      display: flex;
      justify-content: space-between;
      font-size: 0.82rem;
      color: var(--text-muted);
      margin-bottom: 0.3rem;
    }

    .dc-occ-badge strong {
      color: var(--text-strong);
    }

    .mini-progress {
      height: 7px;
      border-radius: 999px;
      background: rgba(125, 134, 156, 0.18);
      overflow: hidden;
    }

    .mini-progress-fill {
      height: 100%;
      border-radius: 999px;
      background: linear-gradient(90deg, var(--success) 0%, #4fb8b5 100%);
    }

    .halls-stack {
      display: flex;
      flex-direction: column;
      gap: 1.1rem;
    }

    .hall-zone {
      padding: 1rem 1.1rem;
      border-radius: 11px;
      background: var(--surface-subtle);
      border: 1px solid var(--border);
    }

    .hall-zone-header {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 0.5rem;
      margin-bottom: 0.85rem;
    }

    .hall-zone-title {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.5rem;
    }

    .hall-code {
      padding: 0.16rem 0.5rem;
      border-radius: 6px;
      background: var(--badge-info-bg);
      color: var(--badge-info-text);
      font-weight: 700;
      font-size: 0.78rem;
    }

    .cages-grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(250px, 1fr));
      gap: 0.85rem;
    }

    .cage-tile {
      text-align: left;
      font-family: inherit;
      padding: 0.95rem 1rem;
      border-radius: 11px;
      background: var(--cage-bg);
      border: 1px solid var(--border);
      color: var(--text);
      cursor: pointer;
      display: flex;
      flex-direction: column;
      gap: 0.45rem;
      transition:
        transform 0.16s ease,
        box-shadow 0.16s ease,
        border-color 0.16s ease;
    }

    .cage-tile:hover {
      transform: translateY(-2px);
      box-shadow: var(--shadow-hover);
      border-color: var(--hot-rose);
    }

    .cage-assigned {
      border-left: 4px solid var(--success);
    }

    .cage-free {
      border: 1.5px dashed var(--border-strong);
      background: var(--cage-free-bg);
    }

    .cage-tile-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.5rem;
    }

    .cage-code {
      font-weight: 800;
      color: var(--text-strong);
      font-size: 0.86rem;
    }

    .cage-name {
      font-weight: 700;
      font-size: 0.95rem;
      color: var(--text-strong);
    }

    .cage-desc {
      font-size: 0.8rem;
      line-height: 1.35;
    }

    .cage-footer {
      margin-top: auto;
      padding-top: 0.5rem;
      border-top: 1px solid rgba(125, 134, 156, 0.16);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.5rem;
    }

    .badge-counter {
      font-size: 0.8rem;
      color: var(--text-strong);
      white-space: nowrap;
    }

    .inspect-summary {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
      gap: 0.9rem;
      padding: 0.9rem 1rem;
      border-radius: 10px;
      background: var(--surface-subtle);
      border: 1px solid var(--border);
    }
  `,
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

  @HostListener('document:keydown.escape')
  onEscapeKey(): void {
    if (this.ui.confirmDialog()) {
      return;
    }
    if (this.inspectedRoom()) {
      this.closeInspectModal();
    }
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
