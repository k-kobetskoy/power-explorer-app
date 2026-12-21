import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { AsyncPipe } from '@angular/common';
import { BreakpointObserver } from '@angular/cdk/layout';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideDatabase, lucideListTree, lucidePalette, lucideTable2 } from '@ng-icons/lucide';
import { HlmDialogImports } from '@spartan-ng/helm/dialog';
import { HlmInputImports } from '@spartan-ng/helm/input';
import { HlmSwitchImports } from '@spartan-ng/helm/switch';
import { HlmTabsImports } from '@spartan-ng/helm/tabs';
import { HlmToggleGroupImports } from '@spartan-ng/helm/toggle-group';
import { HlmTooltip } from '@spartan-ng/helm/tooltip';
import { map } from 'rxjs/operators';
import { ThemePreference, ThemeService } from 'src/app/services/theme.service';
import { DefaultTopService, MAX_TOP, MIN_TOP, isValidTop } from 'src/app/services/default-top.service';
import { DuplicateAttributesMode, DuplicateAttributesService } from 'src/app/services/duplicate-attributes.service';
import { SkipValidationExecuteSource, SkipValidationExecuteSourceService } from 'src/app/services/skip-validation-execute-source.service';
import { ResultValueFormat, ResultValueFormatService } from 'src/app/services/result-value-format.service';
import { ShortcutHintsService } from 'src/app/services/shortcut-hints.service';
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
  { id: 'query-builder', label: 'Query builder', icon: 'lucideListTree' },
  { id: 'result-table', label: 'Result table', icon: 'lucideTable2' },
  { id: 'metadata', label: 'Metadata', icon: 'lucideDatabase' }
];

/** The Settings window. Changes apply immediately, there is no Save button. */
@Component({
  imports: [AsyncPipe, NgIcon, HlmDialogImports, HlmInputImports, HlmSwitchImports, HlmTabsImports, HlmToggleGroupImports, HlmTooltip],
  providers: [provideIcons({ lucideDatabase, lucideListTree, lucidePalette, lucideTable2 })],
  selector: 'app-settings-dialog',
  templateUrl: './settings-dialog.component.html',
  host: { class: 'contents' },
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class SettingsDialogComponent {
  private readonly themeService = inject(ThemeService);
  private readonly cacheSettings = inject(MetadataCacheSettingsService);
  private readonly cacheStorage = inject(CacheStorageService);
  private readonly defaultTopService = inject(DefaultTopService);
  private readonly valueFormatService = inject(ResultValueFormatService);
  private readonly duplicateAttributesService = inject(DuplicateAttributesService);
  private readonly shortcutHintsService = inject(ShortcutHintsService);
  private readonly executeSourceService = inject(SkipValidationExecuteSourceService);

  readonly sections = SETTINGS_SECTIONS;
  section = SETTINGS_SECTIONS[0].id;

  themePreference$ = this.themeService.preference$;
  cacheMetadata$ = this.cacheSettings.enabled$;
  shortcutHints$ = this.shortcutHintsService.enabled$;
  valueFormat$ = this.valueFormatService.format$;
  duplicateMode$ = this.duplicateAttributesService.mode$;
  duplicateOptions: { value: DuplicateAttributesMode, label: string }[] = [
    { value: 'mark', label: 'Mark' },
    { value: 'hide', label: 'Hide' }
  ];
  executeSource$ = this.executeSourceService.source$;
  executeSourceOptions: { value: SkipValidationExecuteSource, label: string }[] = [
    { value: 'tree', label: 'Query tree' },
    { value: 'editor', label: 'Editor text' }
  ];
  readonly minTop = MIN_TOP;
  readonly maxTop = MAX_TOP;
  /** The Default top field shows an error instead of saving a value outside the range */
  topInvalid = false;
  readonly topDisplay = this.defaultTopService.top === null ? '' : String(this.defaultTopService.top);
  valueFormatOptions: { value: ResultValueFormat, label: string }[] = [
    { value: 'formatted', label: 'Formatted' },
    { value: 'raw', label: 'Raw' }
  ];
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

  onShortcutHintsChange(enabled: boolean) {
    this.shortcutHintsService.setEnabled(enabled);
  }

  onCacheMetadataChange(enabled: boolean) {
    this.cacheSettings.setEnabled(enabled);
    // What was loaded under the old setting is dropped, and the open lists load again under the new one
    this.cacheStorage.reload();
  }

  /** Called on change and blur of the field, not on every key. Empty means a new query has no top. */
  onTopCommit(input: HTMLInputElement) {
    const text = input.value.trim();
    if (text === '') {
      this.topInvalid = false;
      this.defaultTopService.setTop(null);
      return;
    }
    const value = Number(text);
    this.topInvalid = !isValidTop(value);
    if (!this.topInvalid) {
      this.defaultTopService.setTop(value);
    }
  }

  onValueFormatChange(value: unknown) {
    if (value === 'formatted' || value === 'raw') {
      this.valueFormatService.setFormat(value);
    }
  }

  onExecuteSourceChange(value: unknown) {
    if (value === 'tree' || value === 'editor') {
      this.executeSourceService.setSource(value);
    }
  }

  onDuplicateModeChange(value: unknown) {
    if (value === 'mark' || value === 'hide') {
      this.duplicateAttributesService.setMode(value);
    }
  }
}
