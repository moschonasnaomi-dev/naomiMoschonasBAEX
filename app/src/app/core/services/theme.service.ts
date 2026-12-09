/**
 * Beheert Light / Dark mode via Angular Signals (`signal` + `effect`).
 *
 * - Leest bij opstarten eerst de opgeslagen voorkeur uit `localStorage`, met terugval
 *   op de OS-instelling (`prefers-color-scheme: dark`).
 * - Het `effect()` synchroniseert wijzigingen automatisch met `data-theme` op `<html>`
 *   (waar alle CSS-variabelen in `styles.css` aan hangen) en bewaart de keuze.
 */
import { Injectable, computed, effect, signal } from '@angular/core';

export type ThemeMode = 'light' | 'dark';

export const THEME_STORAGE_KEY = 'dc_badge_theme';

@Injectable({
  providedIn: 'root',
})
export class ThemeService {
  readonly theme = signal<ThemeMode>(this.resolveInitialTheme());
  readonly isDark = computed(() => this.theme() === 'dark');

  constructor() {
    effect(() => {
      const mode = this.theme();
      const root = document.documentElement;
      root.setAttribute('data-theme', mode);
      root.style.colorScheme = mode;
      try {
        localStorage.setItem(THEME_STORAGE_KEY, mode);
      } catch {
        // Negeer storage-fouten in afgeschermde browseromgevingen
      }
    });
  }

  toggle(): void {
    this.theme.update((current) => (current === 'dark' ? 'light' : 'dark'));
  }

  setTheme(mode: ThemeMode): void {
    this.theme.set(mode);
  }

  private resolveInitialTheme(): ThemeMode {
    try {
      const stored = localStorage.getItem(THEME_STORAGE_KEY);
      if (stored === 'dark' || stored === 'light') {
        return stored;
      }
    } catch {
      // Negeer storage-fouten
    }

    if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches) {
      return 'dark';
    }
    return 'light';
  }
}
