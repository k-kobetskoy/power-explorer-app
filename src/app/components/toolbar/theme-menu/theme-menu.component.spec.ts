import { ComponentFixture, TestBed } from '@angular/core/testing';
import { THEME_STORAGE_KEY, ThemePreference, ThemeService } from '../../../services/theme.service';
import { ThemeMenuComponent } from './theme-menu.component';

describe('ThemeMenuComponent', () => {
  let fixture: ComponentFixture<ThemeMenuComponent>;
  let theme: ThemeService;

  const themeButton = () => fixture.nativeElement.querySelector('button') as HTMLButtonElement;
  const items = () => Array.from(document.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]'));
  const item = (label: string) => items().find(button => button.textContent.trim() === label)!;
  const checkedItems = () => items().filter(button => button.getAttribute('aria-checked') === 'true').map(button => button.textContent.trim());

  const openMenu = () => {
    themeButton().click();
    fixture.detectChanges();
  };

  beforeEach(() => {
    localStorage.removeItem(THEME_STORAGE_KEY);
    TestBed.configureTestingModule({ imports: [ThemeMenuComponent] });
    theme = TestBed.inject(ThemeService);
    fixture = TestBed.createComponent(ThemeMenuComponent);
    fixture.detectChanges();
  });

  afterEach(() => {
    fixture.destroy();
    localStorage.removeItem(THEME_STORAGE_KEY);
    document.documentElement.classList.remove('dark');
    document.documentElement.style.colorScheme = '';
  });

  it.each<[ThemePreference, string]>([
    ['system', 'Theme: System'],
    ['light', 'Theme: Light'],
    ['dark', 'Theme: Dark']
  ])('names the button after the %s preference', (preference, label) => {
    theme.setPreference(preference);
    fixture.detectChanges();

    expect(themeButton().getAttribute('aria-label')).toBe(label);
  });

  it('lists the themes in the order of Settings and checks the current one', () => {
    theme.setPreference('light');
    openMenu();

    expect(items().map(button => button.textContent.trim())).toEqual(['System', 'Light', 'Dark']);
    expect(checkedItems()).toEqual(['Light']);
    expect(items().every(button => button.querySelector('ng-icon svg') !== null)).toBe(true);
  });

  it.each<[string, ThemePreference]>([['System', 'system'], ['Light', 'light'], ['Dark', 'dark']])(
    'sets the preference when %s is picked and closes the menu', (label, preference) => {
      const setPreference = vi.spyOn(theme, 'setPreference');
      openMenu();

      item(label).click();
      fixture.detectChanges();

      expect(setPreference).toHaveBeenCalledExactlyOnceWith(preference);
      expect(items()).toEqual([]);
    });

  it('follows a change made elsewhere, also while the menu is open', () => {
    openMenu();

    theme.setPreference('dark');
    fixture.detectChanges();

    expect(themeButton().getAttribute('aria-label')).toBe('Theme: Dark');
    expect(checkedItems()).toEqual(['Dark']);
  });
});
