/**
 * Eigen profielpagina (`/profile`, toegankelijk voor alle ingelogde rollen).
 *
 * Rolspecifiek gedrag:
 * - `BADGEOWNER`: mag eigen persoonlijke gegevens + wachtwoord aanpassen en ziet daaronder
 *   de eigen badgegegevens en toegewezen serverruimtes als alleen-lezen overzicht.
 * - `SECURITY`: volledig alleen-lezen (alle velden `[readonly]`, opslaan verborgen én geblokkeerd).
 * - Overige rollen: eigen gegevens en wachtwoord beheren; synct direct met `AuthService` zodat
 *   de naam in de sidebar meteen bijwerkt.
 */
import { DatePipe } from '@angular/common';
import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AuthUser, BadgeOwner } from '../../core/models';
import { ApiError } from '../../core/services/api.service';
import { AuthService } from '../../core/services/auth.service';
import { DatacenterApiService } from '../../core/services/datacenter-api.service';
import { UiFeedbackService } from '../../core/services/ui-feedback.service';

@Component({
  selector: 'app-profile',
  imports: [FormsModule, DatePipe],
  template: `
    <div class="page-header">
      <div>
        <h1>Mijn Profiel</h1>
        <p class="page-subtitle">
          @if (auth.role() === 'BADGEOWNER') {
            Pas hier je persoonlijke gegevens aan en bekijk je badge-status en toegewezen serverruimtes.
          } @else if (auth.role() === 'SECURITY') {
            Bekijk hier je persoonlijke gegevens. Je profiel is alleen-lezen.
          } @else {
            Beheer je eigen persoonlijke gegevens en wachtwoord.
          }
        </p>
      </div>
    </div>

    @if (errorMessage()) {
      <div class="alert alert-error">{{ errorMessage() }}</div>
    }

    <div class="card">
      <h2 class="card-title" style="margin-bottom: 1rem;">Persoonlijke gegevens</h2>
      <form (ngSubmit)="saveProfile()">
        <div class="form-grid">
          <div class="form-group">
            <label for="firstName">Voornaam</label>
            <input
              id="firstName"
              name="firstName"
              class="form-control"
              required
              [readonly]="auth.role() === 'SECURITY'"
              [ngModel]="firstName()"
              (ngModelChange)="firstName.set($event)"
            />
          </div>
          <div class="form-group">
            <label for="lastName">Achternaam</label>
            <input
              id="lastName"
              name="lastName"
              class="form-control"
              required
              [readonly]="auth.role() === 'SECURITY'"
              [ngModel]="lastName()"
              (ngModelChange)="lastName.set($event)"
            />
          </div>
          <div class="form-group">
            <label for="email">E-mailadres</label>
            <input
              id="email"
              name="email"
              type="email"
              class="form-control"
              required
              [readonly]="auth.role() === 'SECURITY'"
              [ngModel]="email()"
              (ngModelChange)="email.set($event)"
            />
          </div>
          <div class="form-group">
            <label for="phone">Telefoonnummer</label>
            <input
              id="phone"
              name="phone"
              class="form-control"
              [readonly]="auth.role() === 'SECURITY'"
              [ngModel]="phone()"
              (ngModelChange)="phone.set($event)"
              placeholder="+31 6 ..."
            />
          </div>
        </div>

        @if (auth.role() !== 'SECURITY') {
          <hr style="border: none; border-top: 1px solid var(--border); margin: 1.25rem 0;" />
          <h3 style="font-size: 0.95rem; margin-bottom: 0.75rem;">Wachtwoord wijzigen (optioneel)</h3>
          <div class="form-grid">
            <div class="form-group">
              <label for="currentPassword">Huidig wachtwoord</label>
              <input
                id="currentPassword"
                name="currentPassword"
                type="password"
                class="form-control"
                [ngModel]="currentPassword()"
                (ngModelChange)="currentPassword.set($event)"
              />
            </div>
            <div class="form-group">
              <label for="newPassword">Nieuw wachtwoord (min. 6 tekens)</label>
              <input
                id="newPassword"
                name="newPassword"
                type="password"
                class="form-control"
                [ngModel]="newPassword()"
                (ngModelChange)="newPassword.set($event)"
              />
            </div>
          </div>

          <div class="form-actions">
            <button type="submit" class="btn btn-primary" [disabled]="saving()">
              {{ saving() ? 'Opslaan...' : 'Gegevens opslaan' }}
            </button>
          </div>
        }
      </form>
    </div>

    @if (badgeOwnerProfile(); as bo) {
      <div class="card">
        <div class="card-header">
          <h2 class="card-title">Mijn Toegangsbadge (Alleen-lezen)</h2>
          @if (bo.badge; as badge) {
            <span class="badge" [class]="'badge badge-' + badge.effective_status.toLowerCase()">
              {{ badge.effective_status }}
            </span>
          }
        </div>

        @if (bo.badge; as badge) {
          <div class="form-grid">
            <div>
              <div class="muted">Badge-code</div>
              <div class="mono" style="font-size: 1.05rem; font-weight: 700;">{{ badge.badge_code }}</div>
            </div>
            <div>
              <div class="muted">Bedrijf</div>
              <div><strong>{{ bo.company_name }}</strong></div>
            </div>
            <div>
              <div class="muted">Type</div>
              <div>{{ badge.badge_type === 'PERMANENT' ? 'Langdurig (Permanent)' : 'Tijdelijk' }}</div>
            </div>
            <div>
              <div class="muted">Geldigheid</div>
              <div>
                Vanaf {{ badge.valid_from | date: 'dd-MM-yyyy' }}
                @if (badge.valid_until) {
                  t/m {{ badge.valid_until | date: 'dd-MM-yyyy HH:mm' }}
                } @else {
                  (geen einddatum)
                }
              </div>
            </div>
          </div>
        }

        <div style="margin-top: 1.25rem;">
          <h3 style="font-size: 0.95rem; margin-bottom: 0.6rem;">Toegewezen Serverruimtes</h3>
          @if (bo.server_rooms.length === 0) {
            <p class="muted">Je hebt momenteel nog geen toegewezen serverruimtes.</p>
          } @else {
            <div class="table-wrapper">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>Code</th>
                    <th>Serverruimte</th>
                    <th>Zaal</th>
                    <th>Datacenter</th>
                  </tr>
                </thead>
                <tbody>
                  @for (room of bo.server_rooms; track room.id) {
                    <tr>
                      <td class="mono"><strong>{{ room.code }}</strong></td>
                      <td>{{ room.name }}</td>
                      <td>{{ room.hall_name }} ({{ room.hall_code }})</td>
                      <td>{{ room.datacenter_name }} ({{ room.datacenter_city }})</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }
        </div>
      </div>
    }
  `,
})
export class ProfileComponent implements OnInit {
  private readonly api = inject(DatacenterApiService);
  private readonly ui = inject(UiFeedbackService);
  readonly auth = inject(AuthService);

  readonly firstName = signal('');
  readonly lastName = signal('');
  readonly email = signal('');
  readonly phone = signal('');
  readonly currentPassword = signal('');
  readonly newPassword = signal('');

  readonly badgeOwnerProfile = signal<BadgeOwner | null>(null);
  readonly saving = signal(false);
  readonly errorMessage = signal<string | null>(null);

  async ngOnInit(): Promise<void> {
    await this.loadProfile();
  }

  /** Vult de formulier-signals en herkent via `'badge' in profile` of het om een BADGEOWNER gaat. */
  private applyProfile(profile: AuthUser | BadgeOwner): void {
    this.firstName.set(profile.first_name);
    this.lastName.set(profile.last_name);
    this.email.set(profile.email);
    this.phone.set(profile.phone ?? '');

    if ('badge' in profile) {
      this.badgeOwnerProfile.set(profile);
    } else {
      this.badgeOwnerProfile.set(null);
    }
  }

  async loadProfile(): Promise<void> {
    this.errorMessage.set(null);
    try {
      const profile = await this.api.getProfile();
      this.applyProfile(profile);
    } catch (err) {
      this.errorMessage.set(
        err instanceof ApiError ? err.message : 'Kon profiel niet laden.'
      );
    }
  }

  /** Slaat uitsluitend toegestane persoonlijke velden op via `PUT /api/profile`. */
  async saveProfile(): Promise<void> {
    if (this.auth.role() === 'SECURITY') return;

    this.saving.set(true);
    this.errorMessage.set(null);

    try {
      const payload: {
        first_name: string;
        last_name: string;
        email: string;
        phone: string | null;
        current_password?: string;
        new_password?: string;
      } = {
        first_name: this.firstName().trim(),
        last_name: this.lastName().trim(),
        email: this.email().trim(),
        phone: this.phone().trim() || null,
      };

      if (this.newPassword().trim()) {
        payload.current_password = this.currentPassword();
        payload.new_password = this.newPassword();
      }

      const updated = await this.api.updateProfile(payload);
      this.applyProfile(updated);
      this.currentPassword.set('');
      this.newPassword.set('');
      await this.auth.refreshCurrentUser();
      this.ui.success('Je persoonlijke gegevens zijn succesvol bijgewerkt.');
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Opslaan mislukt.';
      this.errorMessage.set(msg);
      this.ui.error(msg);
    } finally {
      this.saving.set(false);
    }
  }
}
