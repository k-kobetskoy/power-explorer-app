import type { Mock } from 'vitest';
import { ApplicationRef } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { LiveAnnouncer } from '@angular/cdk/a11y';
import { provideQueryBuilderTesting } from '../../../query-builder/services/query-builder-test-providers';
import { SettingsLauncherService } from '../../../query-builder/services/shortcuts/settings-launcher.service';
import { ShortcutDispatcherService } from '../../../query-builder/services/shortcuts/shortcut-dispatcher.service';
import { SHORTCUT_KEYS_STORAGE_KEY, ShortcutKeysService } from '../../../query-builder/services/shortcuts/shortcut-keys.service';
import { isMacPlatform } from '../../../query-builder/services/shortcuts/shortcut-table';
import { SHORTCUT_HINTS_STORAGE_KEY, ShortcutHintsService } from 'src/app/services/shortcut-hints.service';
import { KeyboardSettingsComponent } from './keyboard-settings.component';

describe('KeyboardSettingsComponent (PER-126)', () => {
  let fixture: ComponentFixture<KeyboardSettingsComponent>;
  let keys: ShortcutKeysService;
  let announce: Mock<(text: string) => void>;
  let opened: Mock<() => void>;
  let unregister: () => void;
  /** What a key does that nobody closer to the focus took: the dialog closing on Esc, the keys of the window. */
  let atDocument: Mock<(event: Event) => void>;

  const root = () => fixture.nativeElement as HTMLElement;
  const mod = (): KeyboardEventInit => isMacPlatform() ? { metaKey: true } : { ctrlKey: true };
  const ctrlLabel = isMacPlatform() ? 'Cmd' : 'Ctrl';
  const row = (id: string) => root().querySelector<HTMLElement>(`[data-row="${id}"]`)!;
  const keyButton = (id: string, place: number | 'add' = 0) => root().querySelector<HTMLButtonElement>(`[data-key="${id}:${place}"]`)!;
  const plusButton = (id: string) => root().querySelector<HTMLButtonElement>(`[data-key="${id}:plus"]`);
  const rowButton = (id: string, label: RegExp) => Array.from(row(id).querySelectorAll('button')).find(button => label.test(button.getAttribute('aria-label') ?? ''));
  const text = (id: string) => row(id).textContent!.replace(/\s+/g, ' ').trim();
  const errorText = () => root().querySelector('[data-testid="shortcut-error"]')?.textContent?.trim();
  const noticeText = () => root().querySelector('[data-testid="shortcut-notice"]')?.textContent?.replace(/\s+/g, ' ').trim();

  async function settle() {
    fixture.detectChanges();
    await fixture.whenStable();
    TestBed.inject(ApplicationRef).tick();
  }

  async function press(element: HTMLElement, init: KeyboardEventInit & { key: string }): Promise<KeyboardEvent> {
    const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
    element.dispatchEvent(event);
    await settle();
    return event;
  }

  async function release(element: HTMLElement, init: KeyboardEventInit & { key: string }): Promise<void> {
    element.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, cancelable: true, ...init }));
    await settle();
  }

  async function click(element: HTMLElement) {
    element.click();
    await settle();
  }

  beforeEach(async () => {
    localStorage.removeItem(SHORTCUT_KEYS_STORAGE_KEY);
    localStorage.removeItem(SHORTCUT_HINTS_STORAGE_KEY);
    announce = vi.fn<(text: string) => void>().mockName('LiveAnnouncer.announce');
    TestBed.configureTestingModule({
      imports: [KeyboardSettingsComponent],
      providers: [...provideQueryBuilderTesting(), { provide: LiveAnnouncer, useValue: { announce } }]
    });
    keys = TestBed.inject(ShortcutKeysService);
    // The one document handler is on, as on the page: a key that is recorded must not reach it
    TestBed.inject(ShortcutDispatcherService);
    opened = vi.fn<() => void>().mockName('open Settings');
    unregister = TestBed.inject(SettingsLauncherService).register(opened);
    atDocument = vi.fn<(event: Event) => void>().mockName('keydown at the document');
    document.addEventListener('keydown', atDocument);
    fixture = TestBed.createComponent(KeyboardSettingsComponent);
    await settle();
  });

  afterEach(() => {
    document.removeEventListener('keydown', atDocument);
    unregister();
    fixture.destroy();
    localStorage.removeItem(SHORTCUT_KEYS_STORAGE_KEY);
    localStorage.removeItem(SHORTCUT_HINTS_STORAGE_KEY);
  });

  describe('the list', () => {
    it('has the Shortcut hints switch first, with the text it had in Appearance', () => {
      const label = root().querySelector('label[for="set-hints"]');

      expect(label?.textContent).toBe('Shortcut hints');
      expect(root().querySelector('#set-hints-desc')?.textContent).toContain('Show the key you pressed');
      expect(root().querySelector('hlm-switch')).not.toBeNull();
    });

    it('turns the hints off and on', async () => {
      const hints = TestBed.inject(ShortcutHintsService);
      expect(hints.enabled).toBe(true);

      fixture.componentInstance.onShortcutHintsChange(false);

      expect(hints.enabled).toBe(false);
    });

    it('lists one row for each command, in five groups, and none for the twins in the editor', () => {
      const groups = Array.from(root().querySelectorAll('h4')).map(heading => heading.textContent!.trim());
      const rows = Array.from(root().querySelectorAll('[data-testid="shortcut-row"]')).map(element => element.getAttribute('data-row'));

      expect(groups).toEqual(['Query', 'History', 'Tree', 'Tabs', 'General', 'Tree (fixed)']);
      expect(rows).toEqual(['execute', 'parse', 'open', 'open-saved', 'save', 'undo', 'redo', 'toggle-off', 'duplicate', 'move-up', 'move-down', 'delete-node',
        'new-tab', 'close-tab', 'reopen-tab', 'next-tab', 'previous-tab', 'metadata', 'list-filter', 'open-settings', 'filter-rows']);
    });

    it('shows the keys of each command, two for Redo', () => {
      expect(text('execute')).toContain(`${ctrlLabel}+Enter`);
      expect(text('parse')).toContain(`${ctrlLabel}+Shift+Enter`);
      expect(text('redo')).toContain(`${ctrlLabel}+Y`);
      expect(text('redo')).toContain(`${ctrlLabel}+Shift+Z`);
      expect(text('delete-node')).toContain('Del');
      expect(text('open-settings')).toContain(`${ctrlLabel}+,`);
    });

    it('lists the navigation keys that cannot be changed, as plain text', () => {
      const fixed = Array.from(root().querySelectorAll('[data-testid="fixed-shortcut"]'));

      expect(fixed.length).toBeGreaterThanOrEqual(8);
      expect(fixed.map(element => element.textContent).join(' ')).toContain('Next node');
      expect(fixed.every(element => element.querySelector('button') === null)).toBe(true);
    });

    it('has no Reset button on a row that has its default, and Reset all is off', () => {
      expect(root().querySelectorAll('[data-testid="reset-shortcut"]')).toHaveLength(0);
      expect(root().querySelector<HTMLButtonElement>('[data-testid="reset-all-shortcuts"]')!.disabled).toBe(true);
    });

    it('offers Add on a command with fewer than two keys, and shows None for a command with no key', async () => {
      expect(plusButton('execute')).not.toBeNull();
      expect(plusButton('redo')).toBeNull();

      keys.remove('execute', 'Mod+Enter');
      await settle();

      expect(text('execute')).toContain('None');
      expect(plusButton('execute')!.getAttribute('aria-label')).toBe('Add shortcut for Execute');
    });
  });

  describe('recording a shortcut', () => {
    it('starts on a click, in the place of the key, and tells the screen reader what to do', async () => {
      const button = keyButton('parse');
      expect(button.getAttribute('aria-label')).toBe(`${ctrlLabel}+Shift+Enter, shortcut for Parse. Enter to change, Delete to remove.`);

      await click(button);

      expect(button.textContent!.trim()).toBe('Press keys…');
      expect(button.getAttribute('aria-label')).toBe('Recording a shortcut for Parse. Press the keys, or Esc to cancel.');
      expect(document.activeElement).toBe(button);
    });

    it('shows the modifiers while only they are down', async () => {
      await click(keyButton('parse'));

      await press(keyButton('parse'), { key: 'Control', ctrlKey: true, shiftKey: false });
      expect(keyButton('parse').textContent!.trim()).toBe('Ctrl+…');

      await press(keyButton('parse'), { key: 'Shift', ctrlKey: true, shiftKey: true });
      expect(keyButton('parse').textContent!.trim()).toBe('Ctrl+Shift+…');
    });

    it('shows what is held now: Press keys again when the modifier is let go', async () => {
      await click(keyButton('parse'));
      await press(keyButton('parse'), { key: 'Control', ctrlKey: true });
      expect(keyButton('parse').textContent!.trim()).toBe('Ctrl+…');

      await release(keyButton('parse'), { key: 'Control' });

      expect(keyButton('parse').textContent!.trim()).toBe('Press keys…');
    });

    it('shows Press keys again after a refused key is let go, and Ctrl+… while Ctrl is still held', async () => {
      await click(keyButton('parse'));

      await press(keyButton('parse'), { key: 'c', ...mod() });
      expect(errorText()).toBe(`${ctrlLabel}+C copies text.`);
      expect(keyButton('parse').textContent!.trim()).toBe(`${ctrlLabel}+…`);

      await release(keyButton('parse'), { key: 'c', ...mod() });
      expect(keyButton('parse').textContent!.trim()).toBe(`${ctrlLabel}+…`);

      await release(keyButton('parse'), { key: isMacPlatform() ? 'Meta' : 'Control' });
      expect(keyButton('parse').textContent!.trim()).toBe('Press keys…');
    });

    it('takes the first key that is allowed, ends the recording and keeps the focus on the key', async () => {
      await click(keyButton('parse'));

      const event = await press(keyButton('parse'), { key: 'p', ...mod() });

      expect(event.defaultPrevented).toBe(true);
      expect(keys.keysOf('parse')).toEqual(['Mod+P']);
      expect(keyButton('parse').textContent!.trim()).toBe(`${ctrlLabel}+P`);
      expect(keyButton('parse').getAttribute('aria-label')).toContain('shortcut for Parse');
      expect(document.activeElement).toBe(keyButton('parse'));
      expect(announce).toHaveBeenCalledWith(`Parse: ${ctrlLabel}+P`);
    });

    it('says why a key is refused, keeps recording, and forgets the reason at the next key', async () => {
      await click(keyButton('parse'));

      await press(keyButton('parse'), { key: 'c', ...mod() });

      expect(errorText()).toBe(`${ctrlLabel}+C copies text.`);
      expect(keys.isChanged('parse')).toBe(false);
      expect(keyButton('parse').textContent!.trim()).toBe(`${ctrlLabel}+…`);
      expect(announce).toHaveBeenCalledWith(`${ctrlLabel}+C copies text.`);

      await press(keyButton('parse'), { key: 'Shift', shiftKey: true });
      expect(errorText()).toBeUndefined();
    });

    it('refuses a key that has no Ctrl or Alt, and the keys of the tree', async () => {
      await click(keyButton('parse'));

      await press(keyButton('parse'), { key: 'p' });
      expect(errorText()).toContain('Add');
      await press(keyButton('parse'), { key: 'ArrowDown' });
      expect(errorText()).toContain('"Next node"');
    });

    it('cancels on Esc, without closing the window, and the second Esc goes on to close it', async () => {
      await click(keyButton('parse'));

      const first = await press(keyButton('parse'), { key: 'Escape' });

      expect(first.defaultPrevented).toBe(true);
      expect(atDocument).not.toHaveBeenCalled();
      expect(keys.isChanged('parse')).toBe(false);
      expect(keyButton('parse').textContent!.trim()).toBe(`${ctrlLabel}+Shift+Enter`);
      expect(document.activeElement).toBe(keyButton('parse'));

      const second = await press(keyButton('parse'), { key: 'Escape' });

      expect(second.defaultPrevented).toBe(false);
      expect(atDocument).toHaveBeenCalledTimes(1);
    });

    it('leaves on Tab without recording it, and the field stops recording', async () => {
      await click(keyButton('parse'));

      const event = await press(keyButton('parse'), { key: 'Tab' });

      expect(event.defaultPrevented).toBe(false);
      expect(keys.isChanged('parse')).toBe(false);
      expect(keyButton('parse').textContent!.trim()).toBe(`${ctrlLabel}+Shift+Enter`);

      await click(keyButton('parse'));
      await press(keyButton('parse'), { key: 'Tab', shiftKey: true });
      expect(keys.isChanged('parse')).toBe(false);
    });

    it('stops recording when the focus goes away', async () => {
      await click(keyButton('parse'));

      keyButton('parse').dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: keyButton('undo') }));
      await settle();

      expect(keyButton('parse').textContent!.trim()).toBe(`${ctrlLabel}+Shift+Enter`);
    });

    it('does not take the keys of the window, which must still reload, zoom and open the tools, and says no', async () => {
      await click(keyButton('parse'));

      const event = await press(keyButton('parse'), { key: 'F5' });

      expect(event.defaultPrevented).toBe(false);
      expect(atDocument).toHaveBeenCalledTimes(1);
      expect(errorText()).toBe('F5 is kept by the window: reload, zoom and developer tools.');
      expect(keys.isChanged('parse')).toBe(false);
      expect(keyButton('parse').textContent!.trim()).toBe('Press keys…');
    });

    it('lets no shortcut of the builder run while it records: Ctrl+, and Ctrl+Z are recorded, not run', async () => {
      await click(keyButton('parse'));
      const settings = await press(keyButton('parse'), { key: ',', ...mod() });

      expect(settings.defaultPrevented).toBe(true);
      expect(opened).not.toHaveBeenCalled();
      expect(atDocument).not.toHaveBeenCalled();
      expect(keys.keysOf('parse')).toEqual(['Mod+,']);

      await click(keyButton('execute'));
      const undo = await press(keyButton('execute'), { key: 'z', ...mod() });

      expect(undo.defaultPrevented).toBe(true);
      expect(atDocument).not.toHaveBeenCalled();
      expect(keys.keysOf('execute')).toEqual(['Mod+Z']);
      expect(keys.keysOf('undo')).toEqual([]);
    });

    it('still runs the shortcuts of the builder when nothing is recording', async () => {
      await press(keyButton('parse'), { key: ',', ...mod() });

      expect(opened).toHaveBeenCalledTimes(1);
    });
  });

  describe('adding and removing', () => {
    it('adds a second shortcut next to the first, and the add button goes away at two', async () => {
      await click(plusButton('parse')!);
      expect(keyButton('parse', 'add').textContent!.trim()).toBe('Press keys…');
      expect(document.activeElement).toBe(keyButton('parse', 'add'));
      expect(plusButton('parse')).toBeNull();

      await press(keyButton('parse', 'add'), { key: 'p', ...mod() });

      expect(keys.keysOf('parse')).toEqual(['Mod+Shift+Enter', 'Mod+P']);
      expect(text('parse')).toContain(`${ctrlLabel}+P`);
      expect(plusButton('parse')).toBeNull();
      expect(document.activeElement).toBe(keyButton('parse', 1));
    });

    it('puts the focus on Add again when an addition is cancelled with Esc', async () => {
      await click(plusButton('parse')!);

      await press(keyButton('parse', 'add'), { key: 'Escape' });

      expect(keyButton('parse', 'add')).toBeNull();
      expect(document.activeElement).toBe(plusButton('parse'));
    });

    it('removes a shortcut with Delete or Backspace on the key, when it is not recording', async () => {
      keyButton('redo', 0).focus();

      const event = await press(keyButton('redo', 0), { key: 'Delete' });

      expect(event.defaultPrevented).toBe(true);
      expect(keys.keysOf('redo')).toEqual([`Mod+Shift+Z`]);

      await press(keyButton('redo', 0), { key: 'Backspace' });
      expect(keys.keysOf('redo')).toEqual([]);
      expect(text('redo')).toContain('None');
      expect(document.activeElement).toBe(plusButton('redo'));
    });

    it('records Delete as a key and does not remove the shortcut, while it records', async () => {
      await click(keyButton('duplicate'));

      await press(keyButton('duplicate'), { key: 'Delete' });

      expect(keys.keysOf('duplicate')).toEqual(['Delete']);
      expect(keys.keysOf('delete-node')).toEqual([]);
    });

    it('removes the shortcut with the X of the field, without losing the focus first', async () => {
      await click(keyButton('execute'));
      const remove = row('execute').querySelector<HTMLButtonElement>('button[aria-label="Remove shortcut"]')!;

      const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
      remove.dispatchEvent(down);
      expect(down.defaultPrevented).toBe(true);
      await click(remove);

      expect(keys.keysOf('execute')).toEqual([]);
      expect(text('execute')).toContain('None');
    });

    it('shows no X when the shortcut is not recording', () => {
      expect(row('execute').querySelector('button[aria-label="Remove shortcut"]')).toBeNull();
    });
  });

  describe('a key that another command has', () => {
    async function moveCtrlD() {
      await click(keyButton('toggle-off'));
      await press(keyButton('toggle-off'), { key: 'd', ...mod() });
    }

    it('is refused for a command that works in the editor, which uses the key itself', async () => {
      await click(keyButton('parse'));
      await press(keyButton('parse'), { key: 'd', ...mod() });

      expect(errorText()).toBe(`${ctrlLabel}+D is used by the XML editor.`);
      expect(keys.keysOf('duplicate')).toEqual(['Mod+D']);
    });

    it('moves to the new command, and says where it came from', async () => {
      await moveCtrlD();

      expect(keys.keysOf('toggle-off')).toEqual(['Mod+D']);
      expect(keys.keysOf('duplicate')).toEqual([]);
      expect(noticeText()).toBe(`${ctrlLabel}+D moved here from Duplicate. Undo`);
      expect(text('duplicate')).toContain('None');
      expect(rowButton('duplicate', /Reset to/)).toBeTruthy();
      expect(announce).toHaveBeenCalledWith(`${ctrlLabel}+D moved from Duplicate to Turn off`);
    });

    it('goes back with Undo, to both commands', async () => {
      await moveCtrlD();

      await click(root().querySelector<HTMLButtonElement>('[data-testid="shortcut-notice"] button')!);

      expect(keys.keysOf('toggle-off')).toEqual(['Mod+/']);
      expect(keys.keysOf('duplicate')).toEqual(['Mod+D']);
      expect(noticeText()).toBeUndefined();
      expect(keys.anyChanged).toBe(false);
    });

    it('is forgotten at the next change', async () => {
      await moveCtrlD();

      await click(keyButton('execute'));
      await press(keyButton('execute'), { key: 'e', ...mod() });

      expect(noticeText()).toBeUndefined();
    });
  });

  describe('reset', () => {
    it('gives one command its default, with the default named in the button', async () => {
      keys.assign('execute', 0, 'Mod+E');
      await settle();

      const reset = rowButton('execute', /Reset to/)!;
      expect(reset.getAttribute('aria-label')).toBe(`Reset to ${ctrlLabel}+Enter`);

      await click(reset);

      expect(keys.keysOf('execute')).toEqual(['Mod+Enter']);
      expect(rowButton('execute', /Reset to/)).toBeUndefined();
    });

    it('names both default keys of Redo, and none for a command that has none', async () => {
      keys.assign('redo', 0, 'Mod+K');
      await settle();

      expect(rowButton('redo', /Reset to/)!.getAttribute('aria-label')).toBe(`Reset to ${ctrlLabel}+Y and ${ctrlLabel}+Shift+Z`);
    });

    it('gives all commands their default at once, says so, and takes it back with Undo', async () => {
      keys.assign('execute', 0, 'Mod+E');
      keys.assign('duplicate', 0, 'Mod+K');
      await settle();
      const resetAll = root().querySelector<HTMLButtonElement>('[data-testid="reset-all-shortcuts"]')!;
      expect(resetAll.disabled).toBe(false);

      await click(resetAll);

      expect(keys.anyChanged).toBe(false);
      expect(noticeText()).toBe('All shortcuts are back to default. Undo');
      expect(resetAll.disabled).toBe(true);

      await click(root().querySelector<HTMLButtonElement>('[data-testid="shortcut-notice"] button')!);

      expect(keys.keysOf('execute')).toEqual(['Mod+E']);
      expect(keys.keysOf('duplicate')).toEqual(['Mod+K']);
      expect(noticeText()).toBeUndefined();
    });
  });

  it('follows a change that was made elsewhere', async () => {
    keys.assign('execute', 0, 'Mod+E');
    await settle();

    expect(text('execute')).toContain(`${ctrlLabel}+E`);
  });
});
