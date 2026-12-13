import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { AsyncPipe } from '@angular/common';
import { BreakpointObserver } from '@angular/cdk/layout';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideDatabase, lucidePalette } from '@ng-icons/lucide';
import { HlmDialogImports } from '@spartan-ng/helm/dialog';
import { HlmSwitchImports } from '@spartan-ng/helm/switch';
import { HlmTabsImports } from '@spartan-ng/helm/tabs';
import { HlmToggleGroupImports } from '@spartan-ng/helm/toggle-group';
import { HlmTooltip } from '@spartan-ng/helm/tooltip';
import { map } from 'rxjs/operators';
import { ThemePreference, ThemeService } from 'src/app/services/theme.service';
import { MetadataCacheSettingsService } from 'src/app/services/metadata-cache-settings.service';
import { CacheStorageService } from 'src/app/services/data-sorage/cache-storage.service';

interface SettingsSection {
  id: string;
  label: string;
  icon: string;
}

/** Sections of the Settings window. A new section is one entry here plus its rows in the template. */
const SETTINGS_SECTIONS: SettingsSection[] = [
  { id: 'appearance', label: 'Appearance', icon: 'lucidePalette' },
  { id: 'metadata', label: 'Metadata', icon: 'lucideDatabase' }
];

/** The Settings window. Changes apply immediately, there is no Save button. */
@Component({
  imports: [AsyncPipe, NgIcon, HlmDialogImports, HlmSwitchImports, HlmTabsImports, HlmToggleGroupImports, HlmTooltip],
  providers: [provideIcons({ lucideDatabase, lucidePalette })],
  selector: 'app-settings-dialog',
  templateUrl: './settings-dialog.component.html',
  host: { class: 'contents' },
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class SettingsDialogComponent {
  private readonly themeService = inject(ThemeService);
  private readonly cacheSettings = inject(MetadataCacheSettingsService);
  private readonly cacheStorage = inject(CacheStorageService);

  readonly sections = SETTINGS_SECTIONS;
  section = SETTINGS_SECTIONS[0].id;

  themePreference$ = this.themeService.preference$;
  cacheMetadata$ = this.cacheSettings.enabled$;
  themeOptions: { value: ThemePreference, label: string }[] = [
    { value: 'system', label: 'System' },
    { value: 'light', label: 'Light' },
    { value: 'dark', label: 'Dark' }
  ];

  /** Below 768 px the section list is an icon rail, so the labels move into tooltips. */
  tooltipsDisabled$ = inject(BreakpointObserver).observe('(min-width: 768px)').pipe(map(state => state.matches));

  onThemeChange(value: unknown) {
    // The group reports string | string[] | null; it is never nullable here
    if (typeof value === 'string') {
      this.themeService.setPreference(value as ThemePreference);
    }
  }

  onCacheMetadataChange(enabled: boolean) {
    this.cacheSettings.setEnabled(enabled);
    // What was loaded under the old setting is dropped, and the open lists load again under the new one
    this.cacheStorage.reload();
  }
}
