import type { MockedObject } from 'vitest';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { BrnDialogRef } from '@spartan-ng/brain/dialog';
import { THEME_STORAGE_KEY, ThemeService } from 'src/app/services/theme.service';
import { METADATA_CACHE_STORAGE_KEY, MetadataCacheSettingsService } from 'src/app/services/metadata-cache-settings.service';
import { CacheStorageService } from 'src/app/services/data-sorage/cache-storage.service';
import { DEFAULT_TOP_STORAGE_KEY, DefaultTopService } from 'src/app/services/default-top.service';
import { DUPLICATE_ATTRIBUTES_STORAGE_KEY, DuplicateAttributesService } from 'src/app/services/duplicate-attributes.service';
import { SKIP_VALIDATION_EXECUTE_SOURCE_STORAGE_KEY, SkipValidationExecuteSourceService } from 'src/app/services/skip-validation-execute-source.service';
import { RESULT_VALUE_FORMAT_STORAGE_KEY, ResultValueFormatService } from 'src/app/services/result-value-format.service';
import { SettingsDialogComponent } from './settings-dialog.component';

describe('SettingsDialogComponent', () => {
  let fixture: ComponentFixture<SettingsDialogComponent>;
  let cacheStorage: MockedObject<CacheStorageService>;

  const reset = () => {
    localStorage.removeItem(THEME_STORAGE_KEY);
    localStorage.removeItem(METADATA_CACHE_STORAGE_KEY);
    localStorage.removeItem(DEFAULT_TOP_STORAGE_KEY);
    localStorage.removeItem(DUPLICATE_ATTRIBUTES_STORAGE_KEY);
    localStorage.removeItem(RESULT_VALUE_FORMAT_STORAGE_KEY);
    localStorage.removeItem(SKIP_VALIDATION_EXECUTE_SOURCE_STORAGE_KEY);
    document.documentElement.classList.remove('dark');
    document.documentElement.style.colorScheme = '';
  };

  const button = (label: string) => Array.from<HTMLButtonElement>(fixture.nativeElement.querySelectorAll('button'))
    .find(b => b.textContent.trim() === label)!;

  beforeEach(() => {
    reset();
    cacheStorage = {
      reload: vi.fn().mockName('CacheStorageService.reload')
    } as unknown as MockedObject<CacheStorageService>;
    TestBed.configureTestingModule({
      imports: [SettingsDialogComponent],
      providers: [{ provide: CacheStorageService, useValue: cacheStorage },
        { provide: BrnDialogRef, useValue: {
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

  it('applies the theme picked in the segmented control', () => {
    button('Dark').click();
    fixture.detectChanges();

    expect(TestBed.inject(ThemeService).preference).toBe('dark');
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(button('Dark').getAttribute('aria-pressed')).toBe('true');
  });

  it('turns metadata caching off and on and reloads the metadata each time', () => {
    const settings = TestBed.inject(MetadataCacheSettingsService);
    expect(settings.enabled).toBe(true);

    fixture.componentInstance.onCacheMetadataChange(false);
    expect(settings.enabled).toBe(false);
    expect(cacheStorage.reload).toHaveBeenCalledTimes(1);

    fixture.componentInstance.onCacheMetadataChange(true);
    expect(settings.enabled).toBe(true);
    expect(cacheStorage.reload).toHaveBeenCalledTimes(2);
  });

  it('turns caching off from the Metadata switch', () => {
    button('Metadata').click();
    fixture.detectChanges();

    (fixture.nativeElement.querySelector('#set-cache') as HTMLElement).click();

    expect(TestBed.inject(MetadataCacheSettingsService).enabled).toBe(false);
    expect(cacheStorage.reload).toHaveBeenCalledTimes(1);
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
});
