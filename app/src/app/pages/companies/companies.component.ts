/**
 * Bedrijvenbeheer (`/companies`, uitsluitend `SUPERADMIN`).
 *
 * Volledige CRUD-pagina voor klantbedrijven (tenants) met live tellers voor gekoppelde
 * clients, badgeowners en serverruimtes. Gebruikt Angular Signals voor formulier-state
 * en `UiFeedbackService` voor bevestigingsmodals en toast-meldingen.
 */
import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Company } from '../../core/models';
import { ApiError } from '../../core/services/api.service';
import { DatacenterApiService } from '../../core/services/datacenter-api.service';
import { UiFeedbackService } from '../../core/services/ui-feedback.service';

@Component({
  selector: 'app-companies',
  imports: [FormsModule],
  template: `
    <div class="page-header">
      <div>
        <h1>Companies</h1>
        <p class="page-subtitle">Beheer klantbedrijven die serverruimtes huren in de datacenters.</p>
      </div>
      <button type="button" class="btn btn-secondary" (click)="loadCompanies()" [disabled]="loading()">
        {{ loading() ? 'Laden...' : 'Vernieuwen' }}
      </button>
    </div>

    @if (errorMessage()) {
      <div class="alert alert-error">{{ errorMessage() }}</div>
    }

    <div class="card">
      <h2 class="card-title" style="margin-bottom: 1rem;">
        {{ editingId() ? 'Company bewerken' : 'Nieuwe company toevoegen' }}
      </h2>
      <form (ngSubmit)="saveCompany()">
        <div class="form-grid">
          <div class="form-group">
            <label>Bedrijfsnaam *</label>
            <input
              name="name"
              class="form-control"
              required
              [ngModel]="form().name"
              (ngModelChange)="patchForm({ name: $event })"
            />
          </div>
          <div class="form-group">
            <label>Contact e-mailadres *</label>
            <input
              name="contactEmail"
              type="email"
              class="form-control"
              required
              [ngModel]="form().contact_email"
              (ngModelChange)="patchForm({ contact_email: $event })"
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
            <label>Adres</label>
            <input
              name="address"
              class="form-control"
              [ngModel]="form().address"
              (ngModelChange)="patchForm({ address: $event })"
            />
          </div>
        </div>

        <div class="form-actions">
          <button type="submit" class="btn btn-primary">
            {{ editingId() ? 'Wijzigingen opslaan' : 'Company aanmaken' }}
          </button>
          @if (editingId()) {
            <button type="button" class="btn btn-secondary" (click)="resetForm()">Annuleren</button>
          }
        </div>
      </form>
    </div>

    <div class="card">
      <div class="table-wrapper">
        <table class="data-table">
          <thead>
            <tr>
              <th>Naam</th>
              <th>Contact</th>
              <th>Adres</th>
              <th>Clients</th>
              <th>Badgeowners</th>
              <th>Serverruimtes</th>
              <th>Acties</th>
            </tr>
          </thead>
          <tbody>
            @for (company of companies(); track company.id) {
              <tr>
                <td><strong>{{ company.name }}</strong></td>
                <td>
                  <div>{{ company.contact_email }}</div>
                  @if (company.phone) {
                    <div class="muted">{{ company.phone }}</div>
                  }
                </td>
                <td>{{ company.address || '—' }}</td>
                <td>{{ company.client_count ?? 0 }}</td>
                <td>{{ company.badgeowner_count ?? 0 }}</td>
                <td>{{ company.server_room_count ?? 0 }}</td>
                <td class="actions-cell">
                  <button type="button" class="btn btn-secondary btn-sm" (click)="editCompany(company)">
                    Bewerken
                  </button>
                  <button type="button" class="btn btn-danger btn-sm" (click)="deleteCompany(company)">
                    Verwijderen
                  </button>
                </td>
              </tr>
            } @empty {
              <tr>
                <td colspan="7" class="muted">Geen companies gevonden.</td>
              </tr>
            }
          </tbody>
        </table>
      </div>
    </div>
  `,
})
export class CompaniesComponent implements OnInit {
  private readonly api = inject(DatacenterApiService);
  private readonly ui = inject(UiFeedbackService);

  readonly loading = signal(false);
  readonly errorMessage = signal<string | null>(null);
  readonly companies = signal<Company[]>([]);

  readonly editingId = signal<number | null>(null);
  readonly form = signal({ name: '', contact_email: '', phone: '', address: '' });

  async ngOnInit(): Promise<void> {
    await this.loadCompanies();
  }

  async loadCompanies(): Promise<void> {
    this.loading.set(true);
    this.errorMessage.set(null);
    try {
      this.companies.set(await this.api.getCompanies());
    } catch (err) {
      this.errorMessage.set(err instanceof ApiError ? err.message : 'Laden mislukt.');
    } finally {
      this.loading.set(false);
    }
  }

  patchForm(patch: Partial<{ name: string; contact_email: string; phone: string; address: string }>): void {
    this.form.update((f) => ({ ...f, ...patch }));
  }

  editCompany(c: Company): void {
    this.editingId.set(c.id);
    this.form.set({
      name: c.name,
      contact_email: c.contact_email,
      phone: c.phone ?? '',
      address: c.address ?? '',
    });
  }

  resetForm(): void {
    this.editingId.set(null);
    this.form.set({ name: '', contact_email: '', phone: '', address: '' });
  }

  /** Maakt een nieuw bedrijf aan (`POST`) of werkt het geselecteerde bedrijf bij (`PUT`). */
  async saveCompany(): Promise<void> {
    this.errorMessage.set(null);
    try {
      const f = this.form();
      const payload = {
        name: f.name,
        contact_email: f.contact_email,
        phone: f.phone.trim() || null,
        address: f.address.trim() || null,
      };
      const id = this.editingId();
      if (id) {
        await this.api.updateCompany(id, payload);
        this.ui.success('Company bijgewerkt.');
      } else {
        await this.api.createCompany(payload);
        this.ui.success('Company aangemaakt.');
      }
      this.resetForm();
      await this.loadCompanies();
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Opslaan mislukt.';
      this.errorMessage.set(msg);
      this.ui.error(msg);
    }
  }

  /** Verwijdert een bedrijf na bevestiging (backend weigert met 409 als er nog gebruikers aanhangen). */
  async deleteCompany(c: Company): Promise<void> {
    const confirmed = await this.ui.confirm({
      title: 'Company verwijderen',
      message: `Weet je zeker dat je company "${c.name}" wilt verwijderen? Dit kan niet ongedaan worden gemaakt.`,
      confirmText: 'Verwijderen',
      variant: 'danger',
    });
    if (!confirmed) {
      return;
    }
    this.errorMessage.set(null);
    try {
      await this.api.deleteCompany(c.id);
      this.ui.success(`Company "${c.name}" verwijderd.`);
      await this.loadCompanies();
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Verwijderen mislukt.';
      this.errorMessage.set(msg);
      this.ui.error(msg);
    }
  }
}
