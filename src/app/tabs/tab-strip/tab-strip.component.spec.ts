import { ComponentFixture, TestBed } from '@angular/core/testing';
import { lucideEllipsis } from '@ng-icons/lucide';
import { provideIcons } from '@ng-icons/core';
import { userEvent } from 'vitest/browser';
import { StripTab, TabStripComponent } from './tab-strip.component';

// The types of `vitest/browser` name this type of Node, which the specs do not load
declare global {
  type BufferEncoding = string;
}

describe('TabStripComponent', () => {
  let fixture: ComponentFixture<TabStripComponent>;
  let asked: string[];

  const tab = (id: string, changes: Partial<StripTab> = {}): StripTab => ({
    id,
    name: `Environment ${id}`,
    user: '',
    number: '',
    environment: { url: `https://${id}.example.com`, apiUrl: `https://${id}.example.com`, friendlyName: `Environment ${id}`, urlName: id },
    account: { name: 'Anna Lee', username: 'anna@example.com', homeAccountId: 'anna' },
    isNew: false,
    canClose: true,
    busy: false,
    reloading: false,
    mark: null,
    filterName: '',
    ...changes
  });

  const tabs = () => Array.from<HTMLButtonElement>(fixture.nativeElement.querySelectorAll('[role="tab"]'));
  const menuItems = () => Array.from<HTMLButtonElement>(document.querySelectorAll('.cdk-overlay-container [role="menuitem"]'));
  const press = (target: HTMLElement, key: string, modifiers: KeyboardEventInit = {}) => {
    target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...modifiers }));
    fixture.detectChanges();
  };

  function render(list: StripTab[], activeId = list[0].id): void {
    fixture.componentRef.setInput('tabs', list);
    fixture.componentRef.setInput('activeId', activeId);
    fixture.detectChanges();
  }

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideIcons({ lucideEllipsis })] });
    fixture = TestBed.createComponent(TabStripComponent);
    asked = [];
    const strip = fixture.componentInstance;
    strip.activate.subscribe(id => asked.push(`activate ${id}`));
    strip.closeTab.subscribe(id => asked.push(`close ${id}`));
    strip.signOut.subscribe(() => asked.push('sign out'));
    document.body.appendChild(fixture.nativeElement);
  });

  afterEach(() => {
    fixture.destroy();
    fixture.nativeElement.remove();
  });

  it('marks the active tab and describes each tab for a screen reader', () => {
    render([tab('a'), tab('b', { mark: { kind: 'waits', reason: 'Sign in required' } })]);

    expect(tabs().map(button => button.getAttribute('aria-selected'))).toEqual(['true', 'false']);
    expect(tabs().map(button => button.tabIndex)).toEqual([0, -1]);
    expect(tabs()[1].getAttribute('aria-label')).toBe('Environment b, Anna Lee, anna@example.com, sign in required');
    expect(tabs()[1].querySelector('.tab-dot')!.getAttribute('data-kind')).toBe('waits');
  });

  it('activates a tab by a click and does not open a menu with it', () => {
    render([tab('a'), tab('b')]);

    tabs()[1].click();
    fixture.detectChanges();

    expect(asked).toEqual(['activate b']);
    expect(menuItems()).toEqual([]);
  });

  it('moves the focus with the arrows and Home and End, and closes with Delete', () => {
    render([tab('a'), tab('b'), tab('c')]);
    tabs()[0].focus();

    press(document.activeElement as HTMLElement, 'ArrowLeft');
    expect(document.activeElement).toBe(tabs()[2]);
    press(document.activeElement as HTMLElement, 'ArrowRight');
    expect(document.activeElement).toBe(tabs()[0]);
    press(document.activeElement as HTMLElement, 'End');
    expect(document.activeElement).toBe(tabs()[2]);
    press(document.activeElement as HTMLElement, 'Home');
    expect(document.activeElement).toBe(tabs()[0]);
    press(document.activeElement as HTMLElement, 'ArrowRight');
    press(document.activeElement as HTMLElement, 'Delete');

    expect(asked).toEqual(['close b']);
  });

  describe('the suffix of a tab', () => {
    const LONG = 'Contoso Production Europe';
    const resting = () => fixture.nativeElement.querySelector('[data-id="b"]') as HTMLElement;
    const width = (selector: string) => resting().querySelector(selector)?.getBoundingClientRect().width ?? 0;
    const userShown = () => width('.tab-user') > 0;

    async function renderResting(name: string, user = ' · Boris'): Promise<void> {
      fixture.nativeElement.style.width = '900px';
      render([tab('a'), tab('b', { name, user, number: ' (2)' })]);
      // The widths of the text change when the web font arrives
      await document.fonts.ready;
    }

    /** A function that gives the resting tab the width that leaves this much to its name beside the whole suffix */
    function squeezer(): (room: number) => void {
      const fixed = resting().getBoundingClientRect().width - width('.tab-label') - width('.tab-room');
      const suffix = width('.tab-user') + width('.tab-number');
      Object.assign(resting().style, { flex: 'none', minWidth: '0', maxWidth: 'none' });
      return room => resting().style.width = `${fixed + suffix + room}px`;
    }

    it('keeps the number and drops the user when the name would get less than 48 px', async () => {
      await renderResting(LONG);
      const squeeze = squeezer();
      const number = width('.tab-number');

      squeeze(40);
      await vi.waitFor(() => expect(userShown()).toBe(false));
      expect(width('.tab-number')).toBe(number);

      squeeze(56);
      await vi.waitFor(() => expect(userShown()).toBe(true));
      expect(width('.tab-number')).toBe(number);

      squeeze(-40);
      await vi.waitFor(() => expect(userShown()).toBe(false));
      expect(width('.tab-number')).toBe(number);
    });

    it('keeps the user beside a name that is shorter than 48 px and fits', async () => {
      await renderResting('UAT');
      const nameWidth = width('.tab-name');
      const squeeze = squeezer();

      squeeze(nameWidth - 6);
      await vi.waitFor(() => expect(userShown()).toBe(false));
      squeeze(nameWidth);

      await vi.waitFor(() => expect(userShown()).toBe(true));
    });

    it('does not change when the pointer comes over the tab', async () => {
      await renderResting(LONG);
      const squeeze = squeezer();
      squeeze(40);
      await vi.waitFor(() => expect(userShown()).toBe(false));
      squeeze(56);
      await vi.waitFor(() => expect(userShown()).toBe(true));

      await userEvent.hover(resting());
      // The close button has taken its place from the name
      expect(width('.tab-room')).toBe(20);
      // Any change of the tabs measures again, also under the pointer
      await renderResting(LONG);

      const shownUnderPointer = userShown();
      await userEvent.unhover(resting());
      expect(shownUnderPointer).toBe(true);
    });

    it('takes the user back when the window gets wider', async () => {
      await renderResting('Dev', ' · Anna Lee-Somerville');
      expect(userShown()).toBe(true);

      fixture.nativeElement.style.width = '300px';
      await vi.waitFor(() => expect(userShown()).toBe(false));
      fixture.nativeElement.style.width = '900px';

      await vi.waitFor(() => expect(userShown()).toBe(true));
    });

    it('has the number in the tooltip and in the name for a screen reader', () => {
      const second = tab('a', { user: ' · Anna', number: ' (2)' });
      render([second]);

      expect(tabs()[0].getAttribute('aria-label')).toBe('Environment a (2), Anna Lee, anna@example.com');
      expect(fixture.componentInstance.tooltip(second).split('\n')[0]).toBe('Environment a (2)');
    });
  });

  it('scrolls the active tab out from under the fade of either edge', async () => {
    fixture.nativeElement.style.width = '420px';
    const list = ['a', 'b', 'c', 'd', 'e'].map(id => tab(id));
    const tablist = () => fixture.nativeElement.querySelector('[role="tablist"]') as HTMLElement;
    render(list);

    render(list, 'e');
    await vi.waitFor(() => expect(tablist().hasAttribute('data-fade-left')).toBe(true));
    expect(tablist().hasAttribute('data-fade-right')).toBe(false);

    render(list, 'a');
    await vi.waitFor(() => expect(tablist().hasAttribute('data-fade-left')).toBe(false));
    expect(tablist().hasAttribute('data-fade-right')).toBe(true);
  });

  it('scrolls a tab that the arrows focus out from under the fade', async () => {
    fixture.nativeElement.style.width = '420px';
    render(['a', 'b', 'c', 'd', 'e'].map(id => tab(id)));
    const tablist = fixture.nativeElement.querySelector('[role="tablist"]') as HTMLElement;
    tabs()[0].focus();

    for (let step = 1; step < 5; step++) {
      press(document.activeElement as HTMLElement, 'ArrowRight');

      await vi.waitFor(() => {
        const fade = tablist.hasAttribute('data-fade-right') ? 24 : 0;
        const focused = document.activeElement!.parentElement!.getBoundingClientRect();
        expect(focused.right).toBeLessThanOrEqual(tablist.getBoundingClientRect().right - fade);
      });
    }
  });

  it('closes by the close button and by a middle click', () => {
    render([tab('a'), tab('b')]);

    fixture.nativeElement.querySelectorAll('.tab-close')[1].click();
    tabs()[0].dispatchEvent(new MouseEvent('auxclick', { button: 1, bubbles: true }));

    expect(asked).toEqual(['close b', 'close a']);
  });

  it('offers no close for a tab that cannot be closed', () => {
    render([tab('a', { canClose: false, isNew: true, environment: null, account: null, name: 'New tab' })]);
    tabs()[0].focus();

    press(tabs()[0], 'Delete');

    expect(fixture.nativeElement.querySelector('.tab-close')).toBeNull();
    expect(asked).toEqual([]);
  });

  for (const [key, modifiers] of [['ContextMenu', {}], ['F10', { shiftKey: true }], ['ArrowDown', { altKey: true }]] as const) {
    it(`opens the menu of the active tab with ${key} and focuses its first item`, () => {
      render([tab('a')]);
      tabs()[0].focus();

      press(tabs()[0], key, modifiers);

      expect(document.activeElement).toBe(menuItems()[0]);
    });
  }

  it('has no menu on a new tab', () => {
    render([tab('a', { isNew: true, environment: null, account: null, name: 'New tab' })]);

    tabs()[0].click();
    fixture.detectChanges();

    expect(menuItems()).toEqual([]);
  });

  it('offers to choose an environment, without reload and account, when there is neither', () => {
    render([tab('a', { environment: null, account: null, name: 'No environment' })]);

    tabs()[0].click();
    fixture.detectChanges();

    expect(menuItems().map(item => item.textContent!.trim())).toEqual(['Choose environment…', 'Reload metadata', 'Filter lists…']);
    expect(menuItems()[1].disabled).toBe(true);
    expect(menuItems()[2].disabled).toBe(true);
  });

  it('asks to sign out of the tab from the menu', () => {
    render([tab('a')]);
    tabs()[0].click();
    fixture.detectChanges();

    menuItems()[3].click();

    expect(asked).toEqual(['sign out']);
  });
});
