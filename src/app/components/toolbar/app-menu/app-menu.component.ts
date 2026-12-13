import { ChangeDetectionStrategy, Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { NgIcon } from '@ng-icons/core';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { HlmDialogService } from '@spartan-ng/helm/dialog';
import { HlmDropdownMenuImports } from '@spartan-ng/helm/dropdown-menu';
import { ThemePreference, ThemeService } from 'src/app/services/theme.service';
import { MetadataCacheSettingsService } from 'src/app/services/metadata-cache-settings.service';
import { CacheStorageService } from 'src/app/services/data-sorage/cache-storage.service';
import { AboutDialogComponent } from './about-dialog/about-dialog.component';

/** The application menu in the toolbar. It is available with or without a signed-in account. */
@Component({
    imports: [CommonModule, NgIcon, HlmButtonImports, HlmDropdownMenuImports],
    selector: 'app-menu',
    templateUrl: './app-menu.component.html',
    changeDetection: ChangeDetectionStrategy.OnPush,
    styleUrls: ['./app-menu.component.css']
})
export class AppMenuComponent {
  cacheMetadata$ = this.cacheSettings.enabled$;
  themePreference$ = this.themeService.preference$;
  themeOptions: { value: ThemePreference, label: string }[] = [
    { value: 'system', label: 'Same as system' },
    { value: 'light', label: 'Light' },
    { value: 'dark', label: 'Dark' }
  ];

  constructor(
    private dialog: HlmDialogService,
    private themeService: ThemeService,
    private cacheSettings: MetadataCacheSettingsService,
    private cacheStorage: CacheStorageService
  ) { }

  onCacheMetadataToggle() {
    this.cacheSettings.setEnabled(!this.cacheSettings.enabled);
    // What was loaded under the old setting is dropped, and the open lists load again under the new one
    this.cacheStorage.reload();
  }

  onThemeSelect(preference: ThemePreference) {
    this.themeService.setPreference(preference);
  }

  onAboutClick() {
    this.dialog.open(AboutDialogComponent, {
      contentClass: 'h-[610px] max-h-[calc(100vh-2rem)] overflow-hidden p-0 sm:max-w-[980px]',
      showCloseButton: false
    });
  }
}
