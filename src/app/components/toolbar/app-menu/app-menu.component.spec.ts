import type { MockedObject } from 'vitest';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { provideIcons } from '@ng-icons/core';
import { lucideEllipsis } from '@ng-icons/lucide';
import { HlmDialogService } from '@spartan-ng/helm/dialog';
import { AboutDialogComponent } from './about-dialog/about-dialog.component';
import { SettingsDialogComponent } from './settings-dialog/settings-dialog.component';
import { AppMenuComponent } from './app-menu.component';
import { provideQueryBuilderTesting } from '../../query-builder/services/query-builder-test-providers';
import { isMacPlatform } from '../../query-builder/services/shortcuts/shortcut-table';
import { ShortcutDispatcherService } from '../../query-builder/services/shortcuts/shortcut-dispatcher.service';
import { SHORTCUT_KEYS_STORAGE_KEY, ShortcutKeysService } from '../../query-builder/services/shortcuts/shortcut-keys.service';

describe('AppMenuComponent', () => {
  let fixture: ComponentFixture<AppMenuComponent>;
  let dialog: MockedObject<HlmDialogService>;
  let closed$: Subject<unknown>;

  const menuButton = () => fixture.nativeElement.querySelector('button') as HTMLButtonElement;

  const openMenu = () => {
    menuButton().click();
    fixture.detectChanges();
  };

  const menuItem = (label: string) => Array.from(document.querySelectorAll<HTMLButtonElement>('[hlmDropdownMenu] button'))
    .find(button => button.textContent.includes(label))!;

  const mod = (): KeyboardEventInit => isMacPlatform() ? { metaKey: true } : { ctrlKey: true };

  const pressCtrlComma = (init: KeyboardEventInit = mod()) => {
    const event = new KeyboardEvent('keydown', { key: ',', cancelable: true, ...init });
    document.dispatchEvent(event);
    return event;
  };

  beforeEach(() => {
    localStorage.removeItem(SHORTCUT_KEYS_STORAGE_KEY);
    closed$ = new Subject();
    dialog = {
      open: vi.fn().mockName('HlmDialogService.open')
    } as unknown as MockedObject<HlmDialogService>;
    dialog.open.mockReturnValue({ closed$: closed$.asObservable() } as ReturnType<HlmDialogService['open']>);
    TestBed.configureTestingModule({
      imports: [AppMenuComponent],
      providers: [provideQueryBuilderTesting(), provideIcons({ lucideEllipsis }), { provide: HlmDialogService, useValue: dialog }]
    });
    // The shortcut table opens Settings, through the one document handler
    TestBed.inject(ShortcutDispatcherService);
    fixture = TestBed.createComponent(AppMenuComponent);
    fixture.detectChanges();
  });

  afterEach(() => {
    fixture.destroy();
    localStorage.removeItem(SHORTCUT_KEYS_STORAGE_KEY);
  });

  it('has only the Settings and About items', () => {
    openMenu();

    const items = Array.from(document.querySelectorAll('[hlmDropdownMenu] button')).map(b => b.textContent.trim());

    expect(items.length).toBe(2);
    expect(items[0]).toContain('Settings');
    expect(items[0]).toContain(isMacPlatform() ? 'Cmd+,' : 'Ctrl+,');
    expect(items[1]).toBe('About');
  });

  it('shows the key of Settings that the user has chosen, and none when it has no key (PER-126)', () => {
    const keys = TestBed.inject(ShortcutKeysService);
    keys.assign('open-settings', 0, 'Mod+J');
    openMenu();

    expect(menuItem('Settings').textContent).toContain(isMacPlatform() ? 'Cmd+J' : 'Ctrl+J');
    expect(menuItem('Settings').querySelector('hlm-dropdown-menu-shortcut')).not.toBeNull();

    keys.remove('open-settings', 'Mod+J');
    fixture.detectChanges();

    expect(menuItem('Settings').querySelector('hlm-dropdown-menu-shortcut')).toBeNull();
  });

  it('opens Settings with the key the user has chosen, and not with the old one (PER-126)', () => {
    TestBed.inject(ShortcutKeysService).assign('open-settings', 0, 'Mod+J');

    expect(pressCtrlComma().defaultPrevented).toBe(false);
    expect(dialog.open).not.toHaveBeenCalled();

    const event = new KeyboardEvent('keydown', { key: 'j', cancelable: true, ...mod() });
    document.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(dialog.open).toHaveBeenCalledTimes(1);
  });

  it('renders an icon for the Settings and About items', () => {
    openMenu();

    expect(menuItem('Settings').querySelector('ng-icon svg')).not.toBeNull();
    expect(menuItem('About').querySelector('ng-icon svg')).not.toBeNull();
  });

  it('opens the Settings window from the menu and returns focus to the menu button when it closes', () => {
    openMenu();

    menuItem('Settings').click();
    expect(dialog.open).toHaveBeenCalledExactlyOnceWith(SettingsDialogComponent, expect.any(Object));

    closed$.next(undefined);
    expect(document.activeElement).toBe(menuButton());
  });

  it('opens the Settings window on Ctrl+, (Cmd+, on macOS)', () => {
    const event = pressCtrlComma();

    expect(event.defaultPrevented).toBe(true);
    expect(dialog.open).toHaveBeenCalledTimes(1);
  });

  it('does not open a second Settings window while one is open', () => {
    pressCtrlComma();
    pressCtrlComma();
    expect(dialog.open).toHaveBeenCalledTimes(1);

    closed$.next(undefined);
    pressCtrlComma();
    expect(dialog.open).toHaveBeenCalledTimes(2);
  });

  it('ignores a plain comma', () => {
    pressCtrlComma({});

    expect(dialog.open).not.toHaveBeenCalled();
  });

  it('opens the About dialog', () => {
    openMenu();

    menuItem('About').click();

    expect(dialog.open).toHaveBeenCalledExactlyOnceWith(AboutDialogComponent, expect.objectContaining({ showCloseButton: false }));
  });
});
