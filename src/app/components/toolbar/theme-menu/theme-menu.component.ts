import { AsyncPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideMonitor, lucideMoon, lucideSun, lucideSunMoon } from '@ng-icons/lucide';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { HlmDropdownMenuImports } from '@spartan-ng/helm/dropdown-menu';
import { HlmTooltip } from '@spartan-ng/helm/tooltip';
import { map } from 'rxjs';
import { ThemePreference, ThemeService } from '../../../services/theme.service';

const THEME_OPTIONS: { value: ThemePreference, label: string, icon: string }[] = [
  { value: 'system', label: 'System', icon: 'lucideMonitor' },
  { value: 'light', label: 'Light', icon: 'lucideSun' },
  { value: 'dark', label: 'Dark', icon: 'lucideMoon' }
];

/** The theme switch of the toolbar. It shows the same choice as Settings. */
@Component({
  imports: [AsyncPipe, NgIcon, HlmButtonImports, HlmDropdownMenuImports, HlmTooltip],
  selector: 'app-theme-menu',
  providers: [provideIcons({ lucideMonitor, lucideMoon, lucideSun, lucideSunMoon })],
  templateUrl: './theme-menu.component.html',
  host: { class: 'flex' },
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class ThemeMenuComponent {
  private readonly themeService = inject(ThemeService);

  readonly options = THEME_OPTIONS;
  readonly preference$ = this.themeService.preference$;
  readonly label$ = this.preference$.pipe(
    map(preference => `Theme: ${THEME_OPTIONS.find(option => option.value === preference).label}`)
  );

  select(preference: ThemePreference) {
    this.themeService.setPreference(preference);
  }
}
