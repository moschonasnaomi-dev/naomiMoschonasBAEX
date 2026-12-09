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
  // Initialiseer het thema direct bij opstarten (ook op /login)
  private readonly theme = inject(ThemeService);
}
