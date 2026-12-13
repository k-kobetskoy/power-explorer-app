import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideIcons } from '@ng-icons/core';
import { lucideEllipsis } from '@ng-icons/lucide';
import { HlmDialogService } from '@spartan-ng/helm/dialog';
import { THEME_STORAGE_KEY, ThemeService } from 'src/app/services/theme.service';
import { METADATA_CACHE_STORAGE_KEY, MetadataCacheSettingsService } from 'src/app/services/metadata-cache-settings.service';
import { CacheStorageService } from 'src/app/services/data-sorage/cache-storage.service';
import { AboutDialogComponent } from './about-dialog/about-dialog.component';
import { AppMenuComponent } from './app-menu.component';

describe('AppMenuComponent', () => {
  let fixture: ComponentFixture<AppMenuComponent>;
  let dialog: jasmine.SpyObj<HlmDialogService>;
  let cacheStorage: jasmine.SpyObj<CacheStorageService>;

  const resetTheme = () => {
    localStorage.removeItem(THEME_STORAGE_KEY);
    localStorage.removeItem(METADATA_CACHE_STORAGE_KEY);
    document.documentElement.classList.remove('dark');
    document.documentElement.style.colorScheme = '';
  };

  const openMenu = () => {
    (fixture.nativeElement.querySelector('button') as HTMLButtonElement).click();
    fixture.detectChanges();
  };

  const menuItem = (label: string) => Array.from(document.querySelectorAll<HTMLButtonElement>('[hlmDropdownMenu] button'))
    .find(button => button.textContent.trim() === label);

  beforeEach(() => {
    resetTheme();
    dialog = jasmine.createSpyObj<HlmDialogService>('HlmDialogService', ['open']);
    cacheStorage = jasmine.createSpyObj<CacheStorageService>('CacheStorageService', ['reload']);
    TestBed.configureTestingModule({
      imports: [AppMenuComponent],
      providers: [provideIcons({ lucideEllipsis }), { provide: HlmDialogService, useValue: dialog },
        { provide: CacheStorageService, useValue: cacheStorage }]
    });
    fixture = TestBed.createComponent(AppMenuComponent);
    fixture.detectChanges();
  });

  afterEach(() => {
    fixture.destroy();
    resetTheme();
  });

  it('applies the theme picked in the menu', () => {
    openMenu();

    menuItem('Dark').click();

    expect(TestBed.inject(ThemeService).preference).toBe('dark');
    expect(document.documentElement.classList.contains('dark')).toBeTrue();
  });

  it('turns metadata caching off and on and reloads the metadata each time', () => {
    const settings = TestBed.inject(MetadataCacheSettingsService);
    expect(settings.enabled).toBeTrue();
    openMenu();

    menuItem('Cache metadata').click();
    expect(settings.enabled).toBeFalse();
    expect(cacheStorage.reload).toHaveBeenCalledTimes(1);

    menuItem('Cache metadata').click();
    expect(settings.enabled).toBeTrue();
    expect(cacheStorage.reload).toHaveBeenCalledTimes(2);
  });

  it('opens the About dialog', () => {
    openMenu();

    menuItem('About').click();

    expect(dialog.open).toHaveBeenCalledOnceWith(AboutDialogComponent, jasmine.objectContaining({ showCloseButton: false }));
  });
});
