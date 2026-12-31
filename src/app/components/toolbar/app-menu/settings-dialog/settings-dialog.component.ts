import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { AsyncPipe } from '@angular/common';
import { BreakpointObserver } from '@angular/cdk/layout';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideDatabase, lucideKeyboard, lucideListTree, lucidePalette, lucideTable2 } from '@ng-icons/lucide';
import { HlmDialogImports } from '@spartan-ng/helm/dialog';
import { HlmInputImports } from '@spartan-ng/helm/input';
import { HlmSwitchImports } from '@spartan-ng/helm/switch';
import { HlmTabsImports } from '@spartan-ng/helm/tabs';
import { HlmToggleGroupImports } from '@spartan-ng/helm/toggle-group';
import { HlmTooltip } from '@spartan-ng/helm/tooltip';
import { map } from 'rxjs/operators';
import { ThemePreference, ThemeService } from 'src/app/services/theme.service';
import { DefaultTopService, MAX_TOP, MIN_TOP, isValidTop } from 'src/app/services/default-top.service';
import { DefaultQueryService } from 'src/app/services/default-query.service';
import { DuplicateAttributesMode, DuplicateAttributesService } from 'src/app/services/duplicate-attributes.service';
import { SkipValidationExecuteSource, SkipValidationExecuteSourceService } from 'src/app/services/skip-validation-execute-source.service';
import { ResultValueFormat, ResultValueFormatService } from 'src/app/services/result-value-format.service';
import { MetadataCacheSettingsService } from 'src/app/services/metadata-cache-settings.service';
import { CsvSeparatorName, CsvSeparatorService } from 'src/app/services/csv-separator.service';
import { TreeNameModeService } from 'src/app/services/tree-name-mode.service';
import { LinkAliasModeService } from 'src/app/services/link-alias-mode.service';
import type { LinkAliasMode } from '../../../query-builder/core/link-alias';
import type { NameMode } from '../../../query-builder/core/node-label';
import { TreeNamesPreviewComponent } from './tree-names-preview.component';
import { KeyboardSettingsComponent } from './keyboard-settings.component';
import { LinkAliasPreviewComponent } from './link-alias-preview.component';
import { DefaultQuerySettingComponent } from './default-query-setting.component';

interface SettingsSection {
  id: string;
  label: string;
  icon: string;
}

/** Sections of the Settings window. A new section is one entry here plus its rows in the template. */
const SETTINGS_SECTIONS: SettingsSection[] = [
  { id: 'appearance', label: 'Appearance', icon: 'lucidePalette' },
  { id: 'query-builder', label: 'Query builder', icon: 'lucideListTree' },
  { id: 'keyboard', label: 'Keyboard', icon: 'lucideKeyboard' },
  { id: 'result-table', label: 'Result table', icon: 'lucideTable2' },
  { id: 'metadata', label: 'Metadata', icon: 'lucideDatabase' }
];

/** The Settings window. Changes apply immediately, there is no Save button. */
@Component({
  imports: [AsyncPipe, NgIcon, HlmDialogImports, HlmInputImports, HlmSwitchImports, HlmTabsImports, HlmToggleGroupImports, HlmTooltip, KeyboardSettingsComponent, TreeNamesPreviewComponent, LinkAliasPreviewComponent, DefaultQuerySettingComponent],
  providers: [provideIcons({ lucideDatabase, lucideKeyboard, lucideListTree, lucidePalette, lucideTable2 })],
  selector: 'app-settings-dialog',
  templateUrl: './settings-dialog.component.html',
  host: { class: 'contents' },
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class SettingsDialogComponent {
  private readonly themeService = inject(ThemeService);
  private readonly cacheSettings = inject(MetadataCacheSettingsService);
  private readonly defaultTopService = inject(DefaultTopService);
  private readonly valueFormatService = inject(ResultValueFormatService);
  private readonly duplicateAttributesService = inject(DuplicateAttributesService);
  private readonly executeSourceService = inject(SkipValidationExecuteSourceService);
  private readonly csvSeparatorService = inject(CsvSeparatorService);
  private readonly treeNameModeService = inject(TreeNameModeService);
  private readonly linkAliasModeService = inject(LinkAliasModeService);

  readonly sections = SETTINGS_SECTIONS;
  section = SETTINGS_SECTIONS[0].id;

  themePreference$ = this.themeService.preference$;
  cacheMetadata$ = this.cacheSettings.enabled$;
  valueFormat$ = this.valueFormatService.format$;
  treeNameMode$ = this.treeNameModeService.mode$;
  treeNameOptions: { value: NameMode, label: string }[] = [
    { value: 'logical', label: 'Logical' },
    { value: 'display', label: 'Display' },
    { value: 'both', label: 'Display + Logical' }
  ];
  linkAliasMode$ = this.linkAliasModeService.mode$;
  linkAliasOptions: { value: LinkAliasMode, label: string }[] = [
    { value: 'none', label: 'None' },
    { value: 'short', label: 'Short' },
    { value: 'table', label: 'Table name' }
  ];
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
  readonly defaultQuery$ = inject(DefaultQueryService).query$;
  readonly minTop = MIN_TOP;
  readonly maxTop = MAX_TOP;
  /** The Default top field shows an error instead of saving a value outside the range */
  topInvalid = false;
  readonly topDisplay = this.defaultTopService.top === null ? '' : String(this.defaultTopService.top);
  valueFormatOptions: { value: ResultValueFormat, label: string }[] = [
    { value: 'formatted', label: 'Formatted' },
    { value: 'raw', label: 'Raw' }
  ];
  csvSeparator$ = this.csvSeparatorService.separator$;
  csvSeparatorOptions: { value: CsvSeparatorName, label: string }[] = [
    { value: 'comma', label: 'Comma' },
    { value: 'semicolon', label: 'Semicolon' }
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

  onCacheMetadataChange(enabled: boolean) {
    this.cacheSettings.setEnabled(enabled);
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

  onCsvSeparatorChange(value: unknown) {
    if (value === 'comma' || value === 'semicolon') {
      this.csvSeparatorService.setSeparator(value);
    }
  }

  onExecuteSourceChange(value: unknown) {
    if (value === 'tree' || value === 'editor') {
      this.executeSourceService.setSource(value);
    }
  }

  onTreeNameModeChange(value: unknown) {
    if (value === 'logical' || value === 'display' || value === 'both') {
      this.treeNameModeService.setMode(value);
    }
  }

  onLinkAliasModeChange(value: unknown) {
    if (value === 'none' || value === 'short' || value === 'table') {
      this.linkAliasModeService.setMode(value);
    }
  }

  onDuplicateModeChange(value: unknown) {
    if (value === 'mark' || value === 'hide') {
      this.duplicateAttributesService.setMode(value);
    }
  }
}
