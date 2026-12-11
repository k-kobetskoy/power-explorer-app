import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideIcons } from '@ng-icons/core';
import { lucideEllipsis } from '@ng-icons/lucide';
import { HlmDialogService } from '@spartan-ng/helm/dialog';
import { THEME_STORAGE_KEY, ThemeService } from 'src/app/services/theme.service';
import { AboutDialogComponent } from './about-dialog/about-dialog.component';
import { AppMenuComponent } from './app-menu.component';

describe('AppMenuComponent', () => {
  let fixture: ComponentFixture<AppMenuComponent>;
  let dialog: jasmine.SpyObj<HlmDialogService>;

  const resetTheme = () => {
    localStorage.removeItem(THEME_STORAGE_KEY);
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
    TestBed.configureTestingModule({
      imports: [AppMenuComponent],
      providers: [provideIcons({ lucideEllipsis }), { provide: HlmDialogService, useValue: dialog }]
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

  it('opens the About dialog', () => {
    openMenu();

    menuItem('About').click();

    expect(dialog.open).toHaveBeenCalledOnceWith(AboutDialogComponent, jasmine.objectContaining({ showCloseButton: false }));
  });
});
