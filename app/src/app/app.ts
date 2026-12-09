/**
 * Root-component van de Angular-applicatie (`<app-root>`).
 * Rendert de actieve route via `<router-outlet />` plus de globale toast- en
 * bevestigingsmodal-overlay (`<app-ui-feedback-host />`) boven alle pagina's.
 */
import { Component, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { UiFeedbackHostComponent } from './core/components/ui-feedback-host.component';
import { ThemeService } from './core/services/theme.service';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, UiFeedbackHostComponent],
  template: `
    <router-outlet />
    <app-ui-feedback-host />
  `,
})
export class App {
  // Injecteren van ThemeService activeert het thema-effect direct bij opstarten (ook op /login)
  private readonly theme = inject(ThemeService);
}
