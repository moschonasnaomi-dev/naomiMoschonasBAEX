/**
 * Badgeowners & Badgebeheer (`/badgeowners`, voor `SUPERADMIN`, `NOC_ADMIN`, `SECURITY` en `CLIENT`).
 *
 * Functionaliteit per rol:
 * - `SUPERADMIN` & `NOC_ADMIN`: volledig beheer over alle badgeowners, badges (PERMANENT/TEMPORARY,
 *   geldigheidsperiode, status, 1-klik intrekken/heractiveren) en serverruimte-koppelingen.
 * - `CLIENT`: volledig beheer, maar strikt beperkt tot badgeowners en serverruimtes van het eigen bedrijf.
 * - `SECURITY`: strikt read-only (alleen bekijken, zoeken, detailmodal openen en CSV exporteren).
 *
 * Alle modals ondersteunen sluiten met `Escape` zonder een openstaande globale confirm-modal te verstoren.
 */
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

/** Converteert een UTC ISO-string naar het lokale `YYYY-MM-DDTHH:mm` formaat voor `<input type="datetime-local">`. */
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
  templateUrl: './badgeowners.component.html',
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

  // Biedt in het formulier altijd alleen serverruimtes aan van het gekozen (of eigen) bedrijf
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

  /** Laadt per rol precies de benodigde datasets (SECURITY laadt geen bedrijven/ruimtes voor mutaties). */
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

  /** Reset eerder aangevinkte serverruimtes bij een bedrijfswissel zodat geen kruislingse ruimtes geselecteerd blijven. */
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

  /** Maakt een badgeowner + badge + ruimtekoppelingen aan (`POST`) of werkt deze atomisch bij (`PUT`). */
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

  /** Snelactie om een badge na bevestiging direct in te trekken (`REVOKED`) of opnieuw te activeren (`ACTIVE`). */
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

  /** Exporteert de huidig gefilterde badgeowners naar een Excel-veilig UTF-8 CSV-bestand. */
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
