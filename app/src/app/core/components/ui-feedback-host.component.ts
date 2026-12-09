/**
 * Globale overlay-component (gemount in `<app-root>`) die de toasts en bevestigingsmodal
 * uit `UiFeedbackService` rendert, inclusief ARIA-attributen (`aria-live`, `role="dialog"`,
 * `aria-modal`) en sluiten met de `Escape`-toets.
 */
import { Component, HostListener, inject } from '@angular/core';
import { UiFeedbackService } from '../services/ui-feedback.service';

@Component({
  selector: 'app-ui-feedback-host',
  template: `
    <!-- TOAST NOTIFICATIES -->
    <div class="toast-stack" aria-live="polite" aria-atomic="false">
      @for (toast of ui.toasts(); track toast.id) {
        <div class="toast-item" [class]="'toast-item toast-' + toast.type" role="status">
          <div class="toast-icon" aria-hidden="true">
            @switch (toast.type) {
              @case ('success') {
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M20 6 9 17l-5-5" />
                </svg>
              }
              @case ('error') {
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                  <circle cx="12" cy="12" r="10" />
                  <path d="m15 9-6 6M9 9l6 6" />
                </svg>
              }
              @case ('warning') {
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
                  <path d="M12 9v4M12 17h.01" />
                </svg>
              }
              @default {
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                  <circle cx="12" cy="12" r="10" />
                  <path d="M12 16v-4M12 8h.01" />
                </svg>
              }
            }
          </div>

          <div class="toast-message">{{ toast.message }}</div>

          <button
            type="button"
            class="toast-close"
            (click)="ui.dismissToast(toast.id)"
            aria-label="Melding sluiten"
          >
            ×
          </button>

          <div
            class="toast-progress"
            [style.animation-duration.ms]="toast.durationMs"
          ></div>
        </div>
      }
    </div>

    <!-- BEVESTIGINGSMODAL -->
    @if (ui.confirmDialog(); as dialog) {
      <div
        class="modal-backdrop confirm-backdrop"
        (click)="ui.resolveConfirm(false)"
        role="dialog"
        aria-modal="true"
        aria-labelledby="confirmModalTitle"
      >
        <div class="modal-card confirm-card" (click)="$event.stopPropagation()">
          <div class="confirm-body">
            <div
              class="confirm-badge"
              [class.confirm-badge-danger]="dialog.variant !== 'primary'"
              [class.confirm-badge-primary]="dialog.variant === 'primary'"
              aria-hidden="true"
            >
              @if (dialog.variant === 'primary') {
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                  <circle cx="12" cy="12" r="10" />
                  <path d="M12 16v-4M12 8h.01" />
                </svg>
              } @else {
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
                  <path d="M12 9v4M12 17h.01" />
                </svg>
              }
            </div>

            <div class="confirm-copy">
              <h2 id="confirmModalTitle">{{ dialog.title }}</h2>
              <p>{{ dialog.message }}</p>
            </div>
          </div>

          <div class="confirm-actions">
            <button
              type="button"
              class="btn btn-secondary"
              (click)="ui.resolveConfirm(false)"
            >
              {{ dialog.cancelText || 'Annuleren' }}
            </button>
            <button
              type="button"
              class="btn"
              [class.btn-danger]="dialog.variant !== 'primary'"
              [class.btn-primary]="dialog.variant === 'primary'"
              (click)="ui.resolveConfirm(true)"
            >
              {{ dialog.confirmText || 'Bevestigen' }}
            </button>
          </div>
        </div>
      </div>
    }
  `,
  styles: `
    .toast-stack {
      position: fixed;
      top: 1.15rem;
      right: 1.15rem;
      z-index: 120;
      display: flex;
      flex-direction: column;
      gap: 0.6rem;
      width: min(390px, calc(100vw - 2.3rem));
      pointer-events: none;
    }

    .toast-item {
      position: relative;
      overflow: hidden;
      pointer-events: auto;
      display: flex;
      align-items: flex-start;
      gap: 0.7rem;
      padding: 0.85rem 0.95rem 0.95rem;
      border-radius: 12px;
      background: var(--surface);
      border: 1px solid var(--border-strong);
      color: var(--text-strong);
      box-shadow: 0 14px 32px rgba(10, 8, 24, 0.24);
      animation: toastSlideIn 0.22s cubic-bezier(0.2, 0.85, 0.3, 1);
    }

    @keyframes toastSlideIn {
      from {
        opacity: 0;
        transform: translateX(24px) scale(0.98);
      }
      to {
        opacity: 1;
        transform: translateX(0) scale(1);
      }
    }

    .toast-icon {
      width: 20px;
      height: 20px;
      flex-shrink: 0;
      margin-top: 1px;
    }

    .toast-icon svg {
      width: 20px;
      height: 20px;
    }

    .toast-success {
      border-left: 4px solid var(--success);
    }
    .toast-success .toast-icon {
      color: var(--success);
    }
    .toast-success .toast-progress {
      background: var(--success);
    }

    .toast-error {
      border-left: 4px solid var(--hot-rose);
    }
    .toast-error .toast-icon {
      color: var(--hot-rose);
    }
    .toast-error .toast-progress {
      background: var(--hot-rose);
    }

    .toast-warning {
      border-left: 4px solid var(--warning);
    }
    .toast-warning .toast-icon {
      color: var(--warning);
    }
    .toast-warning .toast-progress {
      background: var(--warning);
    }

    .toast-info {
      border-left: 4px solid var(--lavender-grey);
    }
    .toast-info .toast-icon {
      color: var(--lavender-grey);
    }
    .toast-info .toast-progress {
      background: var(--lavender-grey);
    }

    .toast-message {
      flex: 1;
      font-size: 0.88rem;
      font-weight: 500;
      line-height: 1.4;
    }

    .toast-close {
      border: none;
      background: transparent;
      color: var(--text-muted);
      font-size: 1.2rem;
      line-height: 1;
      padding: 0 0.2rem;
      cursor: pointer;
      transition: color 0.14s ease;
    }

    .toast-close:hover {
      color: var(--text-strong);
    }

    .toast-progress {
      position: absolute;
      left: 0;
      bottom: 0;
      height: 3px;
      width: 100%;
      opacity: 0.7;
      transform-origin: left;
      animation: toastCountdown linear forwards;
    }

    @keyframes toastCountdown {
      from {
        transform: scaleX(1);
      }
      to {
        transform: scaleX(0);
      }
    }

    .confirm-backdrop {
      z-index: 100;
      animation: fadeBackdrop 0.16s ease;
    }

    @keyframes fadeBackdrop {
      from { opacity: 0; }
      to { opacity: 1; }
    }

    .confirm-card {
      max-width: 460px;
      padding: 1.5rem;
      animation: modalPop 0.18s cubic-bezier(0.2, 0.85, 0.3, 1);
    }

    @keyframes modalPop {
      from {
        opacity: 0;
        transform: translateY(8px) scale(0.97);
      }
      to {
        opacity: 1;
        transform: translateY(0) scale(1);
      }
    }

    .confirm-body {
      display: flex;
      align-items: flex-start;
      gap: 0.95rem;
    }

    .confirm-badge {
      width: 42px;
      height: 42px;
      border-radius: 11px;
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }

    .confirm-badge svg {
      width: 22px;
      height: 22px;
    }

    .confirm-badge-danger {
      background: var(--badge-denied-bg);
      border: 1px solid var(--badge-denied-border);
      color: var(--badge-denied-text);
    }

    .confirm-badge-primary {
      background: var(--badge-granted-bg);
      border: 1px solid var(--badge-granted-border);
      color: var(--badge-granted-text);
    }

    .confirm-copy h2 {
      font-size: 1.1rem;
      font-weight: 800;
      color: var(--text-strong);
      margin: 0 0 0.35rem;
    }

    .confirm-copy p {
      font-size: 0.92rem;
      color: var(--text-muted);
      margin: 0;
      line-height: 1.45;
    }

    .confirm-actions {
      display: flex;
      justify-content: flex-end;
      gap: 0.65rem;
      margin-top: 1.45rem;
    }
  `,
})
export class UiFeedbackHostComponent {
  readonly ui = inject(UiFeedbackService);

  // Toegankelijkheid: sluit een geopende bevestigingsmodal als gebruiker op Escape drukt
  @HostListener('document:keydown.escape')
  onEscapeKey(): void {
    if (this.ui.confirmDialog()) {
      this.ui.resolveConfirm(false);
    }
  }
}
