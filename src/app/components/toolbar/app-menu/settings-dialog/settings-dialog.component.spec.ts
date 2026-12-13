import { ComponentFixture, TestBed } from '@angular/core/testing';
import { BrnDialogRef } from '@spartan-ng/brain/dialog';
import { THEME_STORAGE_KEY, ThemeService } from 'src/app/services/theme.service';
import { METADATA_CACHE_STORAGE_KEY, MetadataCacheSettingsService } from 'src/app/services/metadata-cache-settings.service';
import { CacheStorageService } from 'src/app/services/data-sorage/cache-storage.service';
import { SettingsDialogComponent } from './settings-dialog.component';

describe('SettingsDialogComponent', () => {
  let fixture: ComponentFixture<SettingsDialogComponent>;
  let cacheStorage: jasmine.SpyObj<CacheStorageService>;

  const reset = () => {
    localStorage.removeItem(THEME_STORAGE_KEY);
    localStorage.removeItem(METADATA_CACHE_STORAGE_KEY);
    document.documentElement.classList.remove('dark');
    document.documentElement.style.colorScheme = '';
  };

  const button = (label: string) => Array.from<HTMLButtonElement>(fixture.nativeElement.querySelectorAll('button'))
    .find(b => b.textContent.trim() === label);

  beforeEach(() => {
    reset();
    cacheStorage = jasmine.createSpyObj<CacheStorageService>('CacheStorageService', ['reload']);
    TestBed.configureTestingModule({
      imports: [SettingsDialogComponent],
      providers: [{ provide: CacheStorageService, useValue: cacheStorage },
        { provide: BrnDialogRef, useValue: jasmine.createSpyObj<BrnDialogRef>('BrnDialogRef', ['close']) }]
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
    expect(document.documentElement.classList.contains('dark')).toBeTrue();
    expect(button('Dark').getAttribute('aria-pressed')).toBe('true');
  });

  it('turns metadata caching off and on and reloads the metadata each time', () => {
    const settings = TestBed.inject(MetadataCacheSettingsService);
    expect(settings.enabled).toBeTrue();

    fixture.componentInstance.onCacheMetadataChange(false);
    expect(settings.enabled).toBeFalse();
    expect(cacheStorage.reload).toHaveBeenCalledTimes(1);

    fixture.componentInstance.onCacheMetadataChange(true);
    expect(settings.enabled).toBeTrue();
    expect(cacheStorage.reload).toHaveBeenCalledTimes(2);
  });

  it('turns caching off from the Metadata switch', () => {
    button('Metadata').click();
    fixture.detectChanges();

    (fixture.nativeElement.querySelector('#set-cache') as HTMLElement).click();

    expect(TestBed.inject(MetadataCacheSettingsService).enabled).toBeFalse();
    expect(cacheStorage.reload).toHaveBeenCalledTimes(1);
  });
});
