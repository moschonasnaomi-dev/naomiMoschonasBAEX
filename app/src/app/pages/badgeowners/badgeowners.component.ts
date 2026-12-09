import { DatePipe } from '@angular/common';
import { Component, HostListener, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  BadgeOwner,
  BadgeStatus,
  BadgeType,
  Company,
  ServerRoom,
} from '../../core/models';
import { ApiError } from '../../core/services/api.service';
import { AuthService } from '../../core/services/auth.service';
import { DatacenterApiService } from '../../core/services/datacenter-api.service';
import { UiFeedbackService } from '../../core/services/ui-feedback.service';
import { buildCsvContent, triggerCsvDownload } from '../../core/utils/csv.util';

function toLocalDateTimeInput(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

@Component({
  selector: 'app-badgeowners',
  imports: [FormsModule, DatePipe],
  template: `
    <div class="page-header">
      <div>
        <h1>Badgeowners & Toegangsbadges</h1>
        <p class="page-subtitle">
          @if (isSecurity()) {
            Alleen-lezen overzicht van alle badgeowners, hun badge-status en toegewezen serverruimtes.
          } @else if (isClient()) {
            Beheer langdurige en tijdelijke badgeowners voor {{ auth.currentUser()?.company_name }} en wijs serverruimtes toe.
          } @else {
            Beheer alle badgeowners, badges (langdurig/tijdelijk) en serverruimte-toewijzingen.
          }
        </p>
      </div>
      <div style="display: flex; flex-wrap: wrap; gap: 0.6rem;">
        <button
          type="button"
          class="btn btn-secondary"
          (click)="exportBadgeOwnersCsv()"
          [disabled]="filteredBadgeOwners().length === 0"
        >
          Exporteer CSV ({{ filteredBadgeOwners().length }})
        </button>
        <button type="button" class="btn btn-secondary" (click)="loadAll()" [disabled]="loading()">
          {{ loading() ? 'Laden...' : 'Vernieuwen' }}
        </button>
        @if (canManage()) {
          <button type="button" class="btn btn-primary" (click)="openCreateModal()">
            + Nieuwe Badgeowner
          </button>
        }
      </div>
    </div>

    @if (errorMessage()) {
      <div class="alert alert-error">{{ errorMessage() }}</div>
    }

    <div class="card">
      <div class="filter-bar">
        <div class="form-group" style="flex: 1;">
          <label>Zoeken (naam, e-mail, badge-code, bedrijf)</label>
          <input
            class="form-control"
            placeholder="Bijv. BDG-CC-1001 of Jan..."
            [ngModel]="searchTerm()"
            (ngModelChange)="searchTerm.set($event)"
          />
        </div>
        <div class="form-group">
          <label>Badge-status</label>
          <select
            class="form-control"
            [ngModel]="statusFilter()"
            (ngModelChange)="statusFilter.set($event)"
          >
            <option value="ALL">Alle statussen</option>
            <option value="ACTIVE">ACTIVE</option>
            <option value="EXPIRED">EXPIRED (Verlopen)</option>
            <option value="REVOKED">REVOKED (Ingetrokken)</option>
            <option value="INACTIVE">INACTIVE</option>
            <option value="PENDING">PENDING</option>
          </select>
        </div>
        @if (!isClient() && companies().length > 0) {
          <div class="form-group">
            <label>Company</label>
            <select
              class="form-control"
              [ngModel]="companyFilter()"
              (ngModelChange)="companyFilter.set($event)"
            >
              <option value="ALL">Alle companies</option>
              @for (c of companies(); track c.id) {
                <option [value]="c.id">{{ c.name }}</option>
              }
            </select>
          </div>
        }
      </div>

      <div class="table-wrapper">
        <table class="data-table">
          <thead>
            <tr>
              <th>Badgeowner</th>
              <th>Company</th>
              <th>Badge & Type</th>
              <th>Status</th>
              <th>Geldigheid</th>
              <th>Serverruimtes</th>
              <th>Acties</th>
            </tr>
          </thead>
          <tbody>
            @for (bo of filteredBadgeOwners(); track bo.id) {
              <tr>
                <td>
                  <strong>{{ bo.first_name }} {{ bo.last_name }}</strong>
                  <div class="muted">{{ bo.email }}</div>
                  @if (bo.phone) {
                    <div class="muted">{{ bo.phone }}</div>
                  }
                </td>
                <td>{{ bo.company_name }}</td>
                <td>
                  @if (bo.badge; as badge) {
                    <div class="mono"><strong>{{ badge.badge_code }}</strong></div>
                    <span class="badge badge-neutral" style="margin-top: 0.2rem;">
                      {{ badge.badge_type === 'PERMANENT' ? 'Langdurig' : 'Tijdelijk' }}
                    </span>
                  }
                </td>
                <td>
                  @if (bo.badge; as badge) {
                    <span [class]="'badge badge-' + badge.effective_status.toLowerCase()">
                      {{ badge.effective_status }}
                    </span>
                  }
                  @if (!bo.is_active) {
                    <div class="muted" style="color: var(--danger); margin-top: 0.2rem;">
                      Account inactief
                    </div>
                  }
                </td>
                <td>
                  @if (bo.badge; as badge) {
                    <div class="muted">Van: {{ badge.valid_from | date: 'dd-MM-yyyy' }}</div>
                    @if (badge.valid_until) {
                      <div>Tot: {{ badge.valid_until | date: 'dd-MM-yyyy HH:mm' }}</div>
                    } @else {
                      <div class="muted">Onbeperkt</div>
                    }
                  }
                </td>
                <td>
                  @if (bo.server_rooms.length === 0) {
                    <span class="muted">Geen ruimtes</span>
                  } @else {
                    <div class="room-chips">
                      @for (room of bo.server_rooms; track room.id) {
                        <span class="room-chip" [title]="room.datacenter_name + ' / ' + room.hall_name">
                          {{ room.code }}
                        </span>
                      }
                    </div>
                  }
                </td>
                <td class="actions-cell">
                  @if (isSecurity()) {
                    <button
                      type="button"
                      class="btn btn-secondary btn-sm"
                      (click)="detailModalOwner.set(bo)"
                    >
                      Details
                    </button>
                  } @else if (canManage()) {
                    <button
                      type="button"
                      class="btn btn-secondary btn-sm"
                      (click)="openRoomsModal(bo)"
                    >
                      Ruimtes ({{ bo.server_rooms.length }})
                    </button>
                    <button
                      type="button"
                      class="btn btn-secondary btn-sm"
                      (click)="openEditModal(bo)"
                    >
                      Bewerken
                    </button>
                    @if (bo.badge?.status === 'ACTIVE') {
                      <button
                        type="button"
                        class="btn btn-danger btn-sm"
                        (click)="quickToggleRevoke(bo, 'REVOKED')"
                      >
                        Intrekken
                      </button>
                    } @else if (bo.badge) {
                      <button
                        type="button"
                        class="btn btn-secondary btn-sm"
                        (click)="quickToggleRevoke(bo, 'ACTIVE')"
                      >
                        Heractiveren
                      </button>
                    }
                    <button
                      type="button"
                      class="btn btn-danger btn-sm"
                      (click)="deleteBadgeOwner(bo)"
                    >
                      Verwijderen
                    </button>
                  }
                </td>
              </tr>
            } @empty {
              <tr>
                <td colspan="7" class="muted">Geen badgeowners gevonden met de huidige filters.</td>
              </tr>
            }
          </tbody>
        </table>
      </div>
    </div>

    <!-- MODAL: AANMAKEN / BEWERKEN BADGEOWNER -->
    @if (formModalOpen()) {
      <div
        class="modal-backdrop"
        (click)="closeFormModal()"
        role="dialog"
        aria-modal="true"
        aria-labelledby="badgeownerFormModalTitle"
      >
        <div class="modal-card" (click)="$event.stopPropagation()">
          <div class="modal-header">
            <h2 id="badgeownerFormModalTitle">
              {{ editingId() ? 'Badgeowner bewerken' : 'Nieuwe badgeowner aanmaken' }}
            </h2>
            <button
              type="button"
              class="btn btn-secondary btn-sm"
              (click)="closeFormModal()"
              aria-label="Modal sluiten"
            >
              Sluiten
            </button>
          </div>

          @if (modalError()) {
            <div class="alert alert-error">{{ modalError() }}</div>
          }

          <form (ngSubmit)="saveBadgeOwner()">
            <div class="form-grid">
              <div class="form-group">
                <label>Voornaam *</label>
                <input
                  name="boFirstName"
                  class="form-control"
                  required
                  [ngModel]="form().first_name"
                  (ngModelChange)="patchForm({ first_name: $event })"
                />
              </div>
              <div class="form-group">
                <label>Achternaam *</label>
                <input
                  name="boLastName"
                  class="form-control"
                  required
                  [ngModel]="form().last_name"
                  (ngModelChange)="patchForm({ last_name: $event })"
                />
              </div>
              <div class="form-group">
                <label>E-mailadres *</label>
                <input
                  name="boEmail"
                  type="email"
                  class="form-control"
                  required
                  [ngModel]="form().email"
                  (ngModelChange)="patchForm({ email: $event })"
                />
              </div>
              <div class="form-group">
                <label>Telefoonnummer</label>
                <input
                  name="boPhone"
                  class="form-control"
                  [ngModel]="form().phone"
                  (ngModelChange)="patchForm({ phone: $event })"
                />
              </div>
              <div class="form-group">
                <label>{{ editingId() ? 'Nieuw wachtwoord (optioneel)' : 'Wachtwoord * (min. 6 tekens)' }}</label>
                <input
                  name="boPassword"
                  type="password"
                  class="form-control"
                  [required]="!editingId()"
                  [ngModel]="form().password"
                  (ngModelChange)="patchForm({ password: $event })"
                />
              </div>

              @if (!isClient()) {
                <div class="form-group">
                  <label>Company *</label>
                  <select
                    name="boCompanyId"
                    class="form-control"
                    required
                    [ngModel]="form().company_id"
                    (ngModelChange)="onFormCompanyChange(+$event)"
                  >
                    <option [ngValue]="0" disabled>Kies een company...</option>
                    @for (c of companies(); track c.id) {
                      <option [ngValue]="c.id">{{ c.name }}</option>
                    }
                  </select>
                </div>
              }

              <div class="form-group">
                <label>Badge-code (leeg = automatisch)</label>
                <input
                  name="boBadgeCode"
                  class="form-control mono"
                  placeholder="BDG-..."
                  [ngModel]="form().badge_code"
                  (ngModelChange)="patchForm({ badge_code: $event })"
                />
              </div>

              <div class="form-group">
                <label>Type badge *</label>
                <select
                  name="boBadgeType"
                  class="form-control"
                  [ngModel]="form().badge_type"
                  (ngModelChange)="onBadgeTypeChange($event)"
                >
                  <option value="PERMANENT">Langdurig (PERMANENT)</option>
                  <option value="TEMPORARY">Tijdelijk met einddatum (TEMPORARY)</option>
                </select>
              </div>

              <div class="form-group">
                <label>Badge-status *</label>
                <select
                  name="boStatus"
                  class="form-control"
                  [ngModel]="form().status"
                  (ngModelChange)="patchForm({ status: $event })"
                >
                  <option value="ACTIVE">ACTIVE</option>
                  <option value="INACTIVE">INACTIVE</option>
                  <option value="REVOKED">REVOKED (Ingetrokken)</option>
                </select>
              </div>

              <div class="form-group">
                <label>Geldig vanaf (toekomst = PENDING)</label>
                <input
                  name="boValidFrom"
                  type="datetime-local"
                  class="form-control"
                  [ngModel]="form().valid_from"
                  (ngModelChange)="patchForm({ valid_from: $event })"
                />
              </div>

              @if (form().badge_type === 'TEMPORARY') {
                <div class="form-group">
                  <label>Geldig tot (einddatum) *</label>
                  <input
                    name="boValidUntil"
                    type="datetime-local"
                    class="form-control"
                    required
                    [ngModel]="form().valid_until"
                    (ngModelChange)="patchForm({ valid_until: $event })"
                  />
                </div>
              }

              @if (editingId()) {
                <div class="form-group">
                  <label>Accountstatus</label>
                  <select
                    name="boIsActive"
                    class="form-control"
                    [ngModel]="form().is_active"
                    (ngModelChange)="patchForm({ is_active: $event === true || $event === 'true' })"
                  >
                    <option [ngValue]="true">Actief</option>
                    <option [ngValue]="false">Gedeactiveerd</option>
                  </select>
                </div>
              }
            </div>

            <div style="margin-top: 1.25rem;">
              <label style="font-size: 0.85rem; font-weight: 600; color: var(--text-strong);">
                Toegewezen serverruimtes (alleen ruimtes van gekozen bedrijf)
              </label>
              @if (availableRoomsForForm().length === 0) {
                <p class="muted" style="margin-top: 0.35rem;">
                  Geen serverruimtes beschikbaar voor deze company.
                </p>
              } @else {
                <div class="checkbox-list">
                  @for (room of availableRoomsForForm(); track room.id) {
                    <label
                      class="checkbox-item"
                      [class.selected]="form().server_room_ids.includes(room.id)"
                    >
                      <input
                        type="checkbox"
                        [checked]="form().server_room_ids.includes(room.id)"
                        (change)="toggleFormRoom(room.id)"
                      />
                      <div>
                        <div class="mono"><strong>{{ room.code }}</strong> — {{ room.name }}</div>
                        <div class="muted">{{ room.datacenter_name }} / {{ room.hall_name }}</div>
                      </div>
                    </label>
                  }
                </div>
              }
            </div>

            <div class="form-actions">
              <button type="submit" class="btn btn-primary" [disabled]="saving()">
                {{ saving() ? 'Opslaan...' : editingId() ? 'Wijzigingen opslaan' : 'Badgeowner aanmaken' }}
              </button>
              <button type="button" class="btn btn-secondary" (click)="closeFormModal()">
                Annuleren
              </button>
            </div>
          </form>
        </div>
      </div>
    }

    <!-- MODAL: SERVERRUIMTES TOEWIJZEN -->
    @if (roomsModalOwner(); as owner) {
      <div
        class="modal-backdrop"
        (click)="roomsModalOwner.set(null)"
        role="dialog"
        aria-modal="true"
        aria-labelledby="badgeownerRoomsModalTitle"
      >
        <div class="modal-card" (click)="$event.stopPropagation()">
          <div class="modal-header">
            <h2 id="badgeownerRoomsModalTitle">
              Serverruimtes toewijzen — {{ owner.first_name }} {{ owner.last_name }}
            </h2>
            <button
              type="button"
              class="btn btn-secondary btn-sm"
              (click)="roomsModalOwner.set(null)"
              aria-label="Modal sluiten"
            >
              Sluiten
            </button>
          </div>

          <p class="muted">
            Selecteer de specifieke serverruimtes van <strong>{{ owner.company_name }}</strong> waarvoor badge
            <span class="mono"><strong>{{ owner.badge?.badge_code }}</strong></span> toegang krijgt.
          </p>

          @if (modalError()) {
            <div class="alert alert-error">{{ modalError() }}</div>
          }

          @if (availableRoomsForRoomsModal().length === 0) {
            <p class="muted">Dit bedrijf heeft nog geen serverruimtes.</p>
          } @else {
            <div class="checkbox-list">
              @for (room of availableRoomsForRoomsModal(); track room.id) {
                <label
                  class="checkbox-item"
                  [class.selected]="selectedModalRoomIds().includes(room.id)"
                >
                  <input
                    type="checkbox"
                    [checked]="selectedModalRoomIds().includes(room.id)"
                    (change)="toggleRoomsModalRoom(room.id)"
                  />
                  <div>
                    <div class="mono"><strong>{{ room.code }}</strong> — {{ room.name }}</div>
                    <div class="muted">{{ room.datacenter_name }} ({{ room.datacenter_city }}) / {{ room.hall_name }}</div>
                  </div>
                </label>
              }
            </div>
          }

          <div class="form-actions">
            <button type="button" class="btn btn-primary" (click)="saveRoomsAssignment()" [disabled]="saving()">
              {{ saving() ? 'Opslaan...' : 'Toewijzing opslaan' }}
            </button>
            <button type="button" class="btn btn-secondary" (click)="roomsModalOwner.set(null)">
              Annuleren
            </button>
          </div>
        </div>
      </div>
    }

    <!-- MODAL: SECURITY READ-ONLY DETAIL -->
    @if (detailModalOwner(); as bo) {
      <div
        class="modal-backdrop"
        (click)="detailModalOwner.set(null)"
        role="dialog"
        aria-modal="true"
        aria-labelledby="badgeownerDetailModalTitle"
      >
        <div class="modal-card" (click)="$event.stopPropagation()">
          <div class="modal-header">
            <h2 id="badgeownerDetailModalTitle">Badgeowner details (Alleen-lezen)</h2>
            <button
              type="button"
              class="btn btn-secondary btn-sm"
              (click)="detailModalOwner.set(null)"
              aria-label="Modal sluiten"
            >
              Sluiten
            </button>
          </div>

          <div class="form-grid">
            <div>
              <div class="muted">Naam</div>
              <div><strong>{{ bo.first_name }} {{ bo.last_name }}</strong></div>
            </div>
            <div>
              <div class="muted">E-mailadres</div>
              <div>{{ bo.email }}</div>
            </div>
            <div>
              <div class="muted">Telefoon</div>
              <div>{{ bo.phone || '—' }}</div>
            </div>
            <div>
              <div class="muted">Company</div>
              <div><strong>{{ bo.company_name }}</strong></div>
            </div>
            @if (bo.badge; as badge) {
              <div>
                <div class="muted">Badge-code</div>
                <div class="mono"><strong>{{ badge.badge_code }}</strong></div>
              </div>
              <div>
                <div class="muted">Status</div>
                <span [class]="'badge badge-' + badge.effective_status.toLowerCase()">
                  {{ badge.effective_status }}
                </span>
              </div>
              <div>
                <div class="muted">Type</div>
                <div>{{ badge.badge_type === 'PERMANENT' ? 'Langdurig' : 'Tijdelijk' }}</div>
              </div>
              <div>
                <div class="muted">Geldigheid</div>
                <div>
                  {{ badge.valid_from | date: 'dd-MM-yyyy' }}
                  @if (badge.valid_until) {
                    t/m {{ badge.valid_until | date: 'dd-MM-yyyy HH:mm' }}
                  } @else {
                    (onbeperkt)
                  }
                </div>
              </div>
            }
          </div>

          <div style="margin-top: 1.25rem;">
            <h3 style="font-size: 0.95rem; margin-bottom: 0.5rem;">Toegewezen Serverruimtes</h3>
            @if (bo.server_rooms.length === 0) {
              <p class="muted">Geen serverruimtes toegewezen.</p>
            } @else {
              <div class="room-chips">
                @for (room of bo.server_rooms; track room.id) {
                  <span class="room-chip">
                    {{ room.code }} — {{ room.datacenter_code }} / {{ room.hall_name }}
                  </span>
                }
              </div>
            }
          </div>
        </div>
      </div>
    }
  `,
})
export class BadgeownersComponent implements OnInit {
  private readonly api = inject(DatacenterApiService);
  private readonly ui = inject(UiFeedbackService);
  readonly auth = inject(AuthService);

  readonly isSecurity = computed(() => this.auth.role() === 'SECURITY');
  readonly isClient = computed(() => this.auth.role() === 'CLIENT');
  readonly canManage = computed(() =>
    this.auth.hasRole('SUPERADMIN', 'NOC_ADMIN', 'CLIENT')
  );

  readonly loading = signal(false);
  readonly saving = signal(false);
  readonly errorMessage = signal<string | null>(null);
  readonly modalError = signal<string | null>(null);

  readonly badgeowners = signal<BadgeOwner[]>([]);
  readonly serverRooms = signal<ServerRoom[]>([]);
  readonly companies = signal<Company[]>([]);

  // Filters
  readonly searchTerm = signal('');
  readonly statusFilter = signal('ALL');
  readonly companyFilter = signal('ALL');

  readonly filteredBadgeOwners = computed(() => {
    const term = this.searchTerm().trim().toLowerCase();
    const status = this.statusFilter();
    const company = this.companyFilter();

    return this.badgeowners().filter((bo) => {
      if (status !== 'ALL' && bo.badge?.effective_status !== status) {
        return false;
      }
      if (company !== 'ALL' && String(bo.company_id) !== company) {
        return false;
      }
      if (term) {
        const haystack = [
          bo.first_name,
          bo.last_name,
          bo.email,
          bo.company_name ?? '',
          bo.badge?.badge_code ?? '',
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(term)) {
          return false;
        }
      }
      return true;
    });
  });

  // Modals
  readonly formModalOpen = signal(false);
  readonly editingId = signal<number | null>(null);
  readonly form = signal<{
    first_name: string;
    last_name: string;
    email: string;
    phone: string;
    password: string;
    company_id: number;
    is_active: boolean;
    badge_code: string;
    badge_type: BadgeType;
    status: BadgeStatus;
    valid_from: string;
    valid_until: string;
    server_room_ids: number[];
  }>({
    first_name: '',
    last_name: '',
    email: '',
    phone: '',
    password: '',
    company_id: 0,
    is_active: true,
    badge_code: '',
    badge_type: 'PERMANENT',
    status: 'ACTIVE',
    valid_from: '',
    valid_until: '',
    server_room_ids: [],
  });

  readonly roomsModalOwner = signal<BadgeOwner | null>(null);
  readonly selectedModalRoomIds = signal<number[]>([]);
  readonly detailModalOwner = signal<BadgeOwner | null>(null);

  readonly availableRoomsForForm = computed(() => {
    const companyId = this.isClient()
      ? this.auth.currentUser()?.company_id
      : this.form().company_id;
    if (!companyId) return [];
    return this.serverRooms().filter((r) => r.company_id === companyId);
  });

  readonly availableRoomsForRoomsModal = computed(() => {
    const owner = this.roomsModalOwner();
    if (!owner) return [];
    return this.serverRooms().filter((r) => r.company_id === owner.company_id);
  });

  async ngOnInit(): Promise<void> {
    await this.loadAll();
  }

  @HostListener('document:keydown.escape')
  onEscapeKey(): void {
    // Laat een actieve globale bevestigingsmodal voorrang krijgen op Escape
    if (this.ui.confirmDialog()) {
      return;
    }
    if (this.formModalOpen()) {
      this.closeFormModal();
    } else if (this.roomsModalOwner()) {
      this.roomsModalOwner.set(null);
    } else if (this.detailModalOwner()) {
      this.detailModalOwner.set(null);
    }
  }

  async loadAll(): Promise<void> {
    this.loading.set(true);
    this.errorMessage.set(null);

    try {
      const badgeownersPromise = this.api.getBadgeOwners();

      if (this.isSecurity()) {
        this.badgeowners.set(await badgeownersPromise);
      } else if (this.isClient()) {
        const [owners, rooms] = await Promise.all([
          badgeownersPromise,
          this.api.getServerRooms(),
        ]);
        this.badgeowners.set(owners);
        this.serverRooms.set(rooms);
      } else {
        const [owners, rooms, companies] = await Promise.all([
          badgeownersPromise,
          this.api.getServerRooms(),
          this.api.getCompanies(),
        ]);
        this.badgeowners.set(owners);
        this.serverRooms.set(rooms);
        this.companies.set(companies);
      }
    } catch (err) {
      this.errorMessage.set(err instanceof ApiError ? err.message : 'Laden mislukt.');
    } finally {
      this.loading.set(false);
    }
  }

  patchForm(patch: Partial<ReturnType<BadgeownersComponent['form']>>): void {
    this.form.update((f) => ({ ...f, ...patch }));
  }

  openCreateModal(): void {
    this.modalError.set(null);
    this.editingId.set(null);
    const defaultCompanyId = this.isClient()
      ? (this.auth.currentUser()?.company_id ?? 0)
      : (this.companies()[0]?.id ?? 0);

    this.form.set({
      first_name: '',
      last_name: '',
      email: '',
      phone: '',
      password: '',
      company_id: defaultCompanyId,
      is_active: true,
      badge_code: '',
      badge_type: 'PERMANENT',
      status: 'ACTIVE',
      valid_from: '',
      valid_until: '',
      server_room_ids: [],
    });
    this.formModalOpen.set(true);
  }

  openEditModal(bo: BadgeOwner): void {
    this.modalError.set(null);
    this.editingId.set(bo.id);
    this.form.set({
      first_name: bo.first_name,
      last_name: bo.last_name,
      email: bo.email,
      phone: bo.phone ?? '',
      password: '',
      company_id: bo.company_id,
      is_active: bo.is_active,
      badge_code: bo.badge?.badge_code ?? '',
      badge_type: bo.badge?.badge_type ?? 'PERMANENT',
      status: bo.badge?.status ?? 'ACTIVE',
      valid_from: toLocalDateTimeInput(bo.badge?.valid_from),
      valid_until: toLocalDateTimeInput(bo.badge?.valid_until),
      server_room_ids: bo.server_rooms.map((r) => r.id),
    });
    this.formModalOpen.set(true);
  }

  closeFormModal(): void {
    this.formModalOpen.set(false);
    this.modalError.set(null);
  }

  onFormCompanyChange(companyId: number): void {
    this.form.update((f) => ({
      ...f,
      company_id: companyId,
      server_room_ids: [],
    }));
  }

  onBadgeTypeChange(badgeType: BadgeType): void {
    this.form.update((f) => ({
      ...f,
      badge_type: badgeType,
      valid_until: badgeType === 'PERMANENT' ? '' : f.valid_until,
    }));
  }

  toggleFormRoom(roomId: number): void {
    this.form.update((f) => {
      const exists = f.server_room_ids.includes(roomId);
      return {
        ...f,
        server_room_ids: exists
          ? f.server_room_ids.filter((id) => id !== roomId)
          : [...f.server_room_ids, roomId],
      };
    });
  }

  async saveBadgeOwner(): Promise<void> {
    this.saving.set(true);
    this.modalError.set(null);

    try {
      const f = this.form();
      const id = this.editingId();
      const validFromIso = f.valid_from ? new Date(f.valid_from).toISOString() : undefined;
      const validUntilIso =
        f.badge_type === 'TEMPORARY' && f.valid_until
          ? new Date(f.valid_until).toISOString()
          : null;

      if (id) {
        const payload: Parameters<DatacenterApiService['updateBadgeOwner']>[1] = {
          first_name: f.first_name,
          last_name: f.last_name,
          email: f.email,
          phone: f.phone.trim() || null,
          is_active: f.is_active,
          badge_type: f.badge_type,
          status: f.status,
          valid_until: validUntilIso,
          server_room_ids: f.server_room_ids,
        };
        if (validFromIso) {
          payload.valid_from = validFromIso;
        }
        if (!this.isClient()) {
          payload.company_id = f.company_id;
        }
        if (f.badge_code.trim()) {
          payload.badge_code = f.badge_code.trim();
        }
        if (f.password.trim()) {
          payload.password = f.password;
        }
        await this.api.updateBadgeOwner(id, payload);
        this.ui.success('Badgeowner bijgewerkt.');
      } else {
        const payload: Parameters<DatacenterApiService['createBadgeOwner']>[0] = {
          first_name: f.first_name,
          last_name: f.last_name,
          email: f.email,
          phone: f.phone.trim() || null,
          password: f.password,
          badge_type: f.badge_type,
          status: f.status,
          valid_until: validUntilIso,
          server_room_ids: f.server_room_ids,
        };
        if (validFromIso) {
          payload.valid_from = validFromIso;
        }
        if (!this.isClient()) {
          payload.company_id = f.company_id;
        }
        if (f.badge_code.trim()) {
          payload.badge_code = f.badge_code.trim();
        }
        await this.api.createBadgeOwner(payload);
        this.ui.success('Nieuwe badgeowner aangemaakt.');
      }

      this.closeFormModal();
      await this.loadAll();
    } catch (err) {
      this.modalError.set(err instanceof ApiError ? err.message : 'Opslaan mislukt.');
    } finally {
      this.saving.set(false);
    }
  }

  openRoomsModal(bo: BadgeOwner): void {
    this.modalError.set(null);
    this.roomsModalOwner.set(bo);
    this.selectedModalRoomIds.set(bo.server_rooms.map((r) => r.id));
  }

  toggleRoomsModalRoom(roomId: number): void {
    this.selectedModalRoomIds.update((ids) =>
      ids.includes(roomId) ? ids.filter((id) => id !== roomId) : [...ids, roomId]
    );
  }

  async saveRoomsAssignment(): Promise<void> {
    const owner = this.roomsModalOwner();
    if (!owner) return;

    this.saving.set(true);
    this.modalError.set(null);

    try {
      await this.api.updateBadgeOwnerRooms(owner.id, this.selectedModalRoomIds());
      this.roomsModalOwner.set(null);
      this.ui.success('Serverruimte-toewijzing bijgewerkt.');
      await this.loadAll();
    } catch (err) {
      this.modalError.set(err instanceof ApiError ? err.message : 'Opslaan mislukt.');
    } finally {
      this.saving.set(false);
    }
  }

  async quickToggleRevoke(bo: BadgeOwner, targetStatus: BadgeStatus): Promise<void> {
    const isRevoking = targetStatus === 'REVOKED';
    const confirmed = await this.ui.confirm({
      title: isRevoking ? 'Badge direct intrekken' : 'Badge heractiveren',
      message: isRevoking
        ? `Weet je zeker dat je badge ${bo.badge?.badge_code ?? ''} van "${bo.first_name} ${bo.last_name}" per direct wilt intrekken (REVOKED)?`
        : `Badge ${bo.badge?.badge_code ?? ''} van "${bo.first_name} ${bo.last_name}" opnieuw activeren (ACTIVE)?`,
      confirmText: isRevoking ? 'Direct intrekken' : 'Heractiveren',
      variant: isRevoking ? 'danger' : 'primary',
    });
    if (!confirmed) {
      return;
    }
    this.errorMessage.set(null);
    try {
      await this.api.updateBadgeOwner(bo.id, { status: targetStatus });
      if (isRevoking) {
        this.ui.warning(`Badge ${bo.badge?.badge_code ?? ''} is direct ingetrokken.`);
      } else {
        this.ui.success(`Badge ${bo.badge?.badge_code ?? ''} is opnieuw geactiveerd.`);
      }
      await this.loadAll();
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Status wijzigen mislukt.';
      this.errorMessage.set(msg);
      this.ui.error(msg);
    }
  }

  exportBadgeOwnersCsv(): void {
    const rows = this.filteredBadgeOwners().map((bo) => [
      `${bo.first_name} ${bo.last_name}`,
      bo.email,
      bo.phone ?? '',
      bo.company_name ?? '',
      bo.badge?.badge_code ?? '',
      bo.badge?.badge_type ?? '',
      bo.badge?.effective_status ?? '',
      bo.is_active ? 'Actief' : 'Inactief',
      bo.badge?.valid_from ?? '',
      bo.badge?.valid_until ?? 'Onbeperkt',
      bo.server_rooms.map((r) => r.code).join('; '),
    ]);

    const csv = buildCsvContent(
      [
        'Naam',
        'E-mailadres',
        'Telefoon',
        'Company',
        'Badge-code',
        'Type',
        'Effectieve status',
        'Accountstatus',
        'Geldig vanaf',
        'Geldig tot',
        'Toegewezen serverruimtes',
      ],
      rows
    );

    const dateStamp = new Date().toISOString().slice(0, 10);
    triggerCsvDownload(csv, `badgeowners-${dateStamp}.csv`);
    this.ui.success(`${rows.length} badgeowners geëxporteerd naar CSV.`);
  }

  async deleteBadgeOwner(bo: BadgeOwner): Promise<void> {
    const confirmed = await this.ui.confirm({
      title: 'Badgeowner verwijderen',
      message: `Weet je zeker dat je badgeowner "${bo.first_name} ${bo.last_name}" en bijbehorende badge (${bo.badge?.badge_code ?? '—'}) wilt verwijderen?`,
      confirmText: 'Verwijderen',
      variant: 'danger',
    });
    if (!confirmed) {
      return;
    }
    this.errorMessage.set(null);
    try {
      await this.api.deleteBadgeOwner(bo.id);
      this.ui.success(`Badgeowner "${bo.first_name} ${bo.last_name}" verwijderd.`);
      await this.loadAll();
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Verwijderen mislukt.';
      this.errorMessage.set(msg);
      this.ui.error(msg);
    }
  }
}
