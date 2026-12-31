import { ComponentFixture, TestBed } from '@angular/core/testing';
import { BrnDialogRef } from '@spartan-ng/brain/dialog';
import { THEME_STORAGE_KEY, ThemeService } from 'src/app/services/theme.service';
import { METADATA_CACHE_STORAGE_KEY, MetadataCacheSettingsService } from 'src/app/services/metadata-cache-settings.service';
import { DEFAULT_TOP_STORAGE_KEY, DefaultTopService } from 'src/app/services/default-top.service';
import { DUPLICATE_ATTRIBUTES_STORAGE_KEY, DuplicateAttributesService } from 'src/app/services/duplicate-attributes.service';
import { SKIP_VALIDATION_EXECUTE_SOURCE_STORAGE_KEY, SkipValidationExecuteSourceService } from 'src/app/services/skip-validation-execute-source.service';
import { RESULT_VALUE_FORMAT_STORAGE_KEY, ResultValueFormatService } from 'src/app/services/result-value-format.service';
import { CSV_SEPARATOR_STORAGE_KEY, CsvSeparatorService } from 'src/app/services/csv-separator.service';
import { TREE_NAME_MODE_STORAGE_KEY, TreeNameModeService } from 'src/app/services/tree-name-mode.service';
import { DEFAULT_QUERY_STORAGE_KEY, DefaultQueryService } from 'src/app/services/default-query.service';
import { LINK_ALIAS_MODE_STORAGE_KEY } from 'src/app/services/link-alias-mode.service';
import { SettingsDialogComponent } from './settings-dialog.component';

describe('SettingsDialogComponent', () => {
  let fixture: ComponentFixture<SettingsDialogComponent>;

  const reset = () => {
    localStorage.removeItem(THEME_STORAGE_KEY);
    localStorage.removeItem(METADATA_CACHE_STORAGE_KEY);
    localStorage.removeItem(DEFAULT_TOP_STORAGE_KEY);
    localStorage.removeItem(DUPLICATE_ATTRIBUTES_STORAGE_KEY);
    localStorage.removeItem(RESULT_VALUE_FORMAT_STORAGE_KEY);
    localStorage.removeItem(SKIP_VALIDATION_EXECUTE_SOURCE_STORAGE_KEY);
    localStorage.removeItem(CSV_SEPARATOR_STORAGE_KEY);
    localStorage.removeItem(TREE_NAME_MODE_STORAGE_KEY);
    localStorage.removeItem(DEFAULT_QUERY_STORAGE_KEY);
    localStorage.removeItem(LINK_ALIAS_MODE_STORAGE_KEY);
    document.documentElement.classList.remove('dark');
    document.documentElement.style.colorScheme = '';
  };

  const button = (label: string) => Array.from<HTMLButtonElement>(fixture.nativeElement.querySelectorAll('button'))
    .find(b => b.textContent.trim() === label)!;

  beforeEach(() => {
    reset();
    TestBed.configureTestingModule({
      imports: [SettingsDialogComponent],
      providers: [{ provide: BrnDialogRef, useValue: {
          close: vi.fn().mockName('BrnDialogRef.close')
        } }]
    });
    fixture = TestBed.createComponent(SettingsDialogComponent);
    fixture.detectChanges();
  });

  afterEach(() => {
    fixture.destroy();
    reset();
  });

  it('lists the Appearance and Metadata sections and opens on Appearance', () => {
    expect(button('Appearance')).toBeTruthy();
    expect(button('Metadata')).toBeTruthy();
    expect(fixture.componentInstance.section).toBe('appearance');
  });

  it('applies the names in the tree and shows them in the preview (PER-355)', () => {
    fixture.componentInstance.section = 'query-builder';
    fixture.changeDetectorRef.markForCheck();
    fixture.detectChanges();
    const preview = () => fixture.nativeElement.querySelector('app-tree-names-preview [role="img"]') as HTMLElement;
    const description = () => preview().getAttribute('aria-label');

    expect(description()).toBe('Preview: account, name, statecode, new_status, contact outer (c), and, c.lastname like Smith%');

    button('Display').click();
    fixture.detectChanges();
    expect(TestBed.inject(TreeNameModeService).mode).toBe('display');
    expect(localStorage.getItem(TREE_NAME_MODE_STORAGE_KEY)).toBe('display');
    expect(description()).toBe(
      'Preview: Account, Account Name, Status [statecode], Status [new_status], Contact outer (c), and, c.Last Name like Smith%');

    button('Display + Logical').click();
    fixture.detectChanges();
    expect(localStorage.getItem(TREE_NAME_MODE_STORAGE_KEY)).toBe('both');
    expect(description()).toBe('Preview: Account, Account Name [name], Status [statecode], Status [new_status], '
      + 'Contact outer (c), and, c.Last Name [lastname] like Smith%');
    expect(preview().querySelectorAll('button, [tabindex]').length).toBe(0);
  });

  it('switches Default top off while a default query is set (PER-356)', () => {
    fixture.componentInstance.section = 'query-builder';
    fixture.changeDetectorRef.markForCheck();
    fixture.detectChanges();
    const top = () => fixture.nativeElement.querySelector('#set-top') as HTMLInputElement;
    const description = () => fixture.nativeElement.querySelector('#set-top-desc').textContent.trim();
    expect(top().disabled).toBe(false);

    TestBed.inject(DefaultQueryService).set('<fetch><entity name="account" /></fetch>');
    fixture.detectChanges();
    expect(top().disabled).toBe(true);
    expect(description()).toBe('Not used while a default query is set: the query has its own top.');

    TestBed.inject(DefaultQueryService).set(null);
    fixture.detectChanges();
    expect(top().disabled).toBe(false);
  });

  it('keeps the choice of the alias of a new link and shows an example of it (PER-356)', () => {
    fixture.componentInstance.section = 'query-builder';
    fixture.changeDetectorRef.markForCheck();
    fixture.detectChanges();
    const description = () => fixture.nativeElement.querySelector('app-link-alias-preview [role="img"]').getAttribute('aria-label');
    expect(description()).toBe('Example: contact: no alias; contact, second link: no alias; new_project_task: no alias');

    button('Short').click();
    fixture.detectChanges();

    expect(localStorage.getItem(LINK_ALIAS_MODE_STORAGE_KEY)).toBe('short');
    expect(description()).toBe('Example: contact: con; contact, second link: con2; new_project_task: pt');
  });

  it('applies the theme picked in the segmented control', () => {
    button('Dark').click();
    fixture.detectChanges();

    expect(TestBed.inject(ThemeService).preference).toBe('dark');
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(button('Dark').getAttribute('aria-pressed')).toBe('true');
  });

  it('turns metadata caching off and on', () => {
    const settings = TestBed.inject(MetadataCacheSettingsService);
    expect(settings.enabled).toBe(true);

    fixture.componentInstance.onCacheMetadataChange(false);
    expect(settings.enabled).toBe(false);

    fixture.componentInstance.onCacheMetadataChange(true);
    expect(settings.enabled).toBe(true);
  });

  it('turns caching off from the Metadata switch', () => {
    button('Metadata').click();
    fixture.detectChanges();

    (fixture.nativeElement.querySelector('#set-cache') as HTMLElement).click();

    expect(TestBed.inject(MetadataCacheSettingsService).enabled).toBe(false);
  });

  it('lists the new sections between Appearance and Metadata', () => {
    const labels = fixture.componentInstance.sections.map(s => s.label);
    expect(labels).toEqual(['Appearance', 'Query builder', 'Keyboard', 'Result table', 'Metadata']);
    expect(button('Query builder')).toBeTruthy();
    expect(button('Result table')).toBeTruthy();
  });

  describe('Default top', () => {
    const field = () => fixture.nativeElement.querySelector('#set-top') as HTMLInputElement;
    const type = (text: string) => {
      field().value = text;
      field().dispatchEvent(new Event('change'));
      fixture.detectChanges();
    };

    beforeEach(() => {
      button('Query builder').click();
      fixture.detectChanges();
    });

    it('shows the current value', () => {
      expect(field().value).toBe('10');
    });

    it('saves a number in range', () => {
      type('300');
      expect(TestBed.inject(DefaultTopService).top).toBe(300);
      expect(field().getAttribute('aria-invalid')).toBeNull();
    });

    it('saves an empty field as no top', () => {
      type('');
      expect(TestBed.inject(DefaultTopService).top).toBeNull();
    });

    it('does not save a value out of range or not whole, and flags the field', () => {
      for (const bad of ['0', '5001', '2.5']) {
        type(bad);
        expect(TestBed.inject(DefaultTopService).top, bad).toBe(10);
        expect(field().getAttribute('aria-invalid'), bad).toBe('true');
      }
    });
  });

  it('sets the duplicate attributes mode from the Query builder toggle', () => {
    button('Query builder').click();
    fixture.detectChanges();
    expect(button('Mark').getAttribute('aria-pressed')).toBe('true');

    button('Hide').click();
    fixture.detectChanges();

    expect(TestBed.inject(DuplicateAttributesService).mode).toBe('hide');
    expect(button('Hide').getAttribute('aria-pressed')).toBe('true');
  });

  it('sets what Execute runs with Skip validation from the Query builder toggle', () => {
    button('Query builder').click();
    fixture.detectChanges();
    expect(button('Query tree').getAttribute('aria-pressed')).toBe('true');

    button('Editor text').click();
    fixture.detectChanges();

    expect(TestBed.inject(SkipValidationExecuteSourceService).source).toBe('editor');
    expect(localStorage.getItem(SKIP_VALIDATION_EXECUTE_SOURCE_STORAGE_KEY)).toBe('editor');
    expect(button('Editor text').getAttribute('aria-pressed')).toBe('true');
  });

  it('sets the default values from the Result table toggle', () => {
    button('Result table').click();
    fixture.detectChanges();
    button('Raw').click();
    fixture.detectChanges();

    expect(TestBed.inject(ResultValueFormatService).format).toBe('raw');
    expect(button('Raw').getAttribute('aria-pressed')).toBe('true');
  });

  it('sets the CSV separator from the Result table toggle, a comma being the default', () => {
    button('Result table').click();
    fixture.detectChanges();
    expect(button('Comma').getAttribute('aria-pressed')).toBe('true');

    button('Semicolon').click();
    fixture.detectChanges();

    expect(TestBed.inject(CsvSeparatorService).separator).toBe('semicolon');
    expect(button('Semicolon').getAttribute('aria-pressed')).toBe('true');
  });
});
