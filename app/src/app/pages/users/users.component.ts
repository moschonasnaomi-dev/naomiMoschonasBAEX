/**
 * Gebruikers- en Clientbeheer (`/users`, voor `SUPERADMIN` en `NOC_ADMIN`).
 *
 * Rolspecifieke weergave (aansluitend op de backend-rechten in `users.routes.js`):
 * - `SUPERADMIN`: kan alle niet-badgeowner accounts (SUPERADMIN, NOC_ADMIN, SECURITY, CLIENT)
 *   filteren, aanmaken, bewerken en verwijderen (behalve eigen account verwijderen).
 * - `NOC_ADMIN`: kan uitsluitend `CLIENT`-accounts aanmaken en beheren; de rolselectie is vastgezet op CLIENT.
 */
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Company, UserRecord, UserRole } from '../../core/models';
import { ApiError } from '../../core/services/api.service';
import { AuthService } from '../../core/services/auth.service';
import { DatacenterApiService } from '../../core/services/datacenter-api.service';
import { UiFeedbackService } from '../../core/services/ui-feedback.service';

@Component({
  selector: 'app-users',
  imports: [FormsModule],
  template: `
    <div class="page-header">
      <div>
        <h1>{{ isSuperadmin() ? 'Gebruikers & Clients' : 'Clients beheren' }}</h1>
        <p class="page-subtitle">
          @if (isSuperadmin()) {
            Beheer Superadmins, NOC Admins, Security-medewerkers en Clients (badgeowners worden beheerd onder Badgeowners).
          } @else {
            Als NOC Admin beheer je hier alle Client-accounts binnen de verschillende companies.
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

    <div class="card">
      <h2 class="card-title" style="margin-bottom: 1rem;">
        {{ editingId() ? 'Account bewerken' : isSuperadmin() ? 'Nieuwe gebruiker aanmaken' : 'Nieuwe client aanmaken' }}
      </h2>
      <form (ngSubmit)="saveUser()">
        <div class="form-grid">
          <div class="form-group">
            <label>Voornaam *</label>
            <input
              name="firstName"
              class="form-control"
              required
              [ngModel]="form().first_name"
              (ngModelChange)="patchForm({ first_name: $event })"
            />
          </div>
          <div class="form-group">
            <label>Achternaam *</label>
            <input
              name="lastName"
              class="form-control"
              required
              [ngModel]="form().last_name"
              (ngModelChange)="patchForm({ last_name: $event })"
            />
          </div>
          <div class="form-group">
            <label>E-mailadres *</label>
            <input
              name="email"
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
              name="phone"
              class="form-control"
              [ngModel]="form().phone"
              (ngModelChange)="patchForm({ phone: $event })"
            />
          </div>
          <div class="form-group">
            <label>{{ editingId() ? 'Nieuw wachtwoord (optioneel)' : 'Wachtwoord * (min. 6 tekens)' }}</label>
            <input
              name="password"
              type="password"
              class="form-control"
              [required]="!editingId()"
              [ngModel]="form().password"
              (ngModelChange)="patchForm({ password: $event })"
            />
          </div>
          <div class="form-group">
            <label>Rol *</label>
            <select
              name="role"
              class="form-control"
              [disabled]="!isSuperadmin()"
              [ngModel]="form().role"
              (ngModelChange)="onRoleChange($event)"
            >
              @if (isSuperadmin()) {
                <option value="CLIENT">CLIENT</option>
                <option value="NOC_ADMIN">NOC_ADMIN</option>
                <option value="SECURITY">SECURITY</option>
                <option value="SUPERADMIN">SUPERADMIN</option>
              } @else {
                <option value="CLIENT">CLIENT</option>
              }
            </select>
          </div>

          @if (form().role === 'CLIENT') {
            <div class="form-group">
              <label>Company *</label>
              <select
                name="companyId"
                class="form-control"
                required
                [ngModel]="form().company_id"
                (ngModelChange)="patchForm({ company_id: $event })"
              >
                <option [ngValue]="null" disabled>Kies een company...</option>
                @for (c of companies(); track c.id) {
                  <option [ngValue]="c.id">{{ c.name }}</option>
                }
              </select>
            </div>
          }

          @if (editingId()) {
            <div class="form-group">
              <label>Accountstatus</label>
              <select
                name="isActive"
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

        <div class="form-actions">
          <button type="submit" class="btn btn-primary">
            {{ editingId() ? 'Wijzigingen opslaan' : 'Account aanmaken' }}
          </button>
          @if (editingId()) {
            <button type="button" class="btn btn-secondary" (click)="resetForm()">Annuleren</button>
          }
        </div>
      </form>
    </div>

    <div class="card">
      @if (isSuperadmin()) {
        <div class="filter-bar">
          <div class="form-group">
            <label>Filter op rol</label>
            <select
              class="form-control"
              [ngModel]="roleFilter()"
              (ngModelChange)="roleFilter.set($event)"
            >
              <option value="ALL">Alle (excl. Badgeowners)</option>
              <option value="SUPERADMIN">SUPERADMIN</option>
              <option value="NOC_ADMIN">NOC_ADMIN</option>
              <option value="SECURITY">SECURITY</option>
              <option value="CLIENT">CLIENT</option>
            </select>
          </div>
        </div>
      }

      <div class="table-wrapper">
        <table class="data-table">
          <thead>
            <tr>
              <th>Naam</th>
              <th>E-mail</th>
              <th>Rol</th>
              <th>Company</th>
              <th>Status</th>
              <th>Acties</th>
            </tr>
          </thead>
          <tbody>
            @for (u of filteredUsers(); track u.id) {
              <tr>
                <td>
                  <strong>{{ u.first_name }} {{ u.last_name }}</strong>
                  @if (u.phone) {
                    <div class="muted">{{ u.phone }}</div>
                  }
                </td>
                <td>{{ u.email }}</td>
                <td><span class="badge badge-info">{{ u.role }}</span></td>
                <td>{{ u.company_name || '—' }}</td>
                <td>
                  <span class="badge" [class.badge-active]="u.is_active" [class.badge-revoked]="!u.is_active">
                    {{ u.is_active ? 'Actief' : 'Inactief' }}
                  </span>
                </td>
                <td class="actions-cell">
                  <button type="button" class="btn btn-secondary btn-sm" (click)="editUser(u)">
                    Bewerken
                  </button>
                  @if (u.id !== auth.currentUser()?.id) {
                    <button type="button" class="btn btn-danger btn-sm" (click)="deleteUser(u)">
                      Verwijderen
                    </button>
                  }
                </td>
              </tr>
            } @empty {
              <tr>
                <td colspan="6" class="muted">Geen accounts gevonden.</td>
              </tr>
            }
          </tbody>
        </table>
      </div>
    </div>
  `,
})
export class UsersComponent implements OnInit {
  private readonly api = inject(DatacenterApiService);
  private readonly ui = inject(UiFeedbackService);
  readonly auth = inject(AuthService);

  readonly isSuperadmin = computed(() => this.auth.role() === 'SUPERADMIN');
  readonly loading = signal(false);
  readonly errorMessage = signal<string | null>(null);

  readonly users = signal<UserRecord[]>([]);
  readonly companies = signal<Company[]>([]);
  readonly roleFilter = signal<string>('ALL');

  // Filtert BADGEOWNER uit dit scherm (die worden compleet met badge beheerd op `/badgeowners`)
  readonly filteredUsers = computed(() => {
    const list = this.users().filter((u) => u.role !== 'BADGEOWNER');
    if (this.roleFilter() === 'ALL') return list;
    return list.filter((u) => u.role === this.roleFilter());
  });

  readonly editingId = signal<number | null>(null);
  readonly form = signal<{
    first_name: string;
    last_name: string;
    email: string;
    phone: string;
    password: string;
    role: UserRole;
    company_id: number | null;
    is_active: boolean;
  }>({
    first_name: '',
    last_name: '',
    email: '',
    phone: '',
    password: '',
    role: 'CLIENT',
    company_id: null,
    is_active: true,
  });

  async ngOnInit(): Promise<void> {
    await this.loadAll();
  }

  async loadAll(): Promise<void> {
    this.loading.set(true);
    this.errorMessage.set(null);
    try {
      const [users, companies] = await Promise.all([
        this.isSuperadmin() ? this.api.getUsers() : this.api.getUsers({ role: 'CLIENT' }),
        this.api.getCompanies(),
      ]);
      this.users.set(users);
      this.companies.set(companies);
    } catch (err) {
      this.errorMessage.set(err instanceof ApiError ? err.message : 'Laden mislukt.');
    } finally {
      this.loading.set(false);
    }
  }

  patchForm(patch: Partial<ReturnType<UsersComponent['form']>>): void {
    this.form.update((f) => ({ ...f, ...patch }));
  }

  /** Reset `company_id` automatisch naar `null` zodra een niet-CLIENT rol gekozen wordt (conform DB-regel). */
  onRoleChange(role: UserRole): void {
    this.form.update((f) => ({
      ...f,
      role,
      company_id: role === 'CLIENT' ? f.company_id : null,
    }));
  }

  editUser(u: UserRecord): void {
    this.editingId.set(u.id);
    this.form.set({
      first_name: u.first_name,
      last_name: u.last_name,
      email: u.email,
      phone: u.phone ?? '',
      password: '',
      role: u.role,
      company_id: u.company_id,
      is_active: u.is_active,
    });
  }

  resetForm(): void {
    this.editingId.set(null);
    this.form.set({
      first_name: '',
      last_name: '',
      email: '',
      phone: '',
      password: '',
      role: 'CLIENT',
      company_id: null,
      is_active: true,
    });
  }

  async saveUser(): Promise<void> {
    this.errorMessage.set(null);
    try {
      const f = this.form();
      const id = this.editingId();
      if (id) {
        const payload: Parameters<DatacenterApiService['updateUser']>[1] = {
          first_name: f.first_name,
          last_name: f.last_name,
          email: f.email,
          phone: f.phone.trim() || null,
          role: f.role,
          company_id: f.role === 'CLIENT' ? f.company_id : null,
          is_active: f.is_active,
        };
        if (f.password.trim()) {
          payload.password = f.password;
        }
        await this.api.updateUser(id, payload);
        this.ui.success('Gebruiker bijgewerkt.');
      } else {
        await this.api.createUser({
          first_name: f.first_name,
          last_name: f.last_name,
          email: f.email,
          phone: f.phone.trim() || null,
          password: f.password,
          role: f.role,
          company_id: f.role === 'CLIENT' ? f.company_id : null,
        });
        this.ui.success('Gebruiker aangemaakt.');
      }
      this.resetForm();
      await this.loadAll();
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Opslaan mislukt.';
      this.errorMessage.set(msg);
      this.ui.error(msg);
    }
  }

  async deleteUser(u: UserRecord): Promise<void> {
    const confirmed = await this.ui.confirm({
      title: 'Account verwijderen',
      message: `Weet je zeker dat je account "${u.first_name} ${u.last_name}" (${u.email}) wilt verwijderen?`,
      confirmText: 'Verwijderen',
      variant: 'danger',
    });
    if (!confirmed) {
      return;
    }
    this.errorMessage.set(null);
    try {
      await this.api.deleteUser(u.id);
      this.ui.success(`Gebruiker "${u.first_name} ${u.last_name}" verwijderd.`);
      await this.loadAll();
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Verwijderen mislukt.';
      this.errorMessage.set(msg);
      this.ui.error(msg);
    }
  }
}
