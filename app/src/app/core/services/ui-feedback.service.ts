/**
 * Centrale UI-feedback service voor toast-notificaties en eigen bevestigingsmodals.
 *
 * Vervangt de blokkerende browser-`window.confirm()` / `alert()` door een reactieve
 * signal-gebaseerde overlay (`UiFeedbackHostComponent`) met een schone Promise-API:
 * `const ok = await this.ui.confirm({ title: ..., message: ... });`
 */
import { Injectable, signal } from '@angular/core';

export type ToastType = 'success' | 'error' | 'info' | 'warning';

export interface ToastItem {
  id: number;
  type: ToastType;
  message: string;
  durationMs: number;
}

export interface ConfirmOptions {
  title: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  variant?: 'danger' | 'primary';
}

@Injectable({
  providedIn: 'root',
})
export class UiFeedbackService {
  readonly toasts = signal<ToastItem[]>([]);
  readonly confirmDialog = signal<ConfirmOptions | null>(null);

  private nextToastId = 1;
  private readonly timers = new Map<number, ReturnType<typeof setTimeout>>();
  private pendingConfirmResolver: ((result: boolean) => void) | null = null;

  /** Voegt een toast toe (max. 5 zichtbaar tegelijk) en plant automatisch sluiten in. */
  showToast(message: string, type: ToastType = 'info', durationMs = 4200): number {
    const id = this.nextToastId++;
    const item: ToastItem = { id, type, message, durationMs };

    this.toasts.update((list) => [...list.slice(-4), item]);

    const timer = setTimeout(() => {
      this.dismissToast(id);
    }, durationMs);
    this.timers.set(id, timer);

    return id;
  }

  success(message: string, durationMs = 4000): number {
    return this.showToast(message, 'success', durationMs);
  }

  error(message: string, durationMs = 5500): number {
    return this.showToast(message, 'error', durationMs);
  }

  warning(message: string, durationMs = 4800): number {
    return this.showToast(message, 'warning', durationMs);
  }

  info(message: string, durationMs = 4200): number {
    return this.showToast(message, 'info', durationMs);
  }

  dismissToast(id: number): void {
    const timer = this.timers.get(id);
    if (timer) {
      clearTimeout(timer);
      this.timers.delete(id);
    }
    this.toasts.update((list) => list.filter((t) => t.id !== id));
  }

  /**
   * Opent de bevestigingsmodal en retourneert een Promise die `true` (bevestigd) of
   * `false` (geannuleerd / Escape / backdrop-klik) oplevert.
   */
  confirm(options: ConfirmOptions): Promise<boolean> {
    if (this.pendingConfirmResolver) {
      this.pendingConfirmResolver(false);
      this.pendingConfirmResolver = null;
    }

    this.confirmDialog.set({
      confirmText: 'Bevestigen',
      cancelText: 'Annuleren',
      variant: 'danger',
      ...options,
    });

    return new Promise<boolean>((resolve) => {
      this.pendingConfirmResolver = resolve;
    });
  }

  resolveConfirm(accepted: boolean): void {
    const resolver = this.pendingConfirmResolver;
    this.pendingConfirmResolver = null;
    this.confirmDialog.set(null);
    resolver?.(accepted);
  }
}
