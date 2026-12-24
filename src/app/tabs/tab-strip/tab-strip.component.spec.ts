import { ComponentFixture, TestBed } from '@angular/core/testing';
import { lucideEllipsis } from '@ng-icons/lucide';
import { provideIcons } from '@ng-icons/core';
import { StripTab, TabStripComponent } from './tab-strip.component';

describe('TabStripComponent', () => {
  let fixture: ComponentFixture<TabStripComponent>;
  let asked: string[];

  const tab = (id: string, changes: Partial<StripTab> = {}): StripTab => ({
    id,
    name: `Environment ${id}`,
    suffix: '',
    environment: { url: `https://${id}.example.com`, apiUrl: `https://${id}.example.com`, friendlyName: `Environment ${id}`, urlName: id },
    account: { name: 'Anna Lee', username: 'anna@example.com', homeAccountId: 'anna' },
    isNew: false,
    canClose: true,
    busy: false,
    reloading: false,
    mark: null,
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

  it('drops the suffix of a squeezed tab and takes it back when there is room again', async () => {
    const host: HTMLElement = fixture.nativeElement;
    const shown = () => host.querySelector<HTMLElement>('.tab-suffix')!.offsetWidth > 0;
    host.style.width = '900px';
    render([tab('a'), tab('b', { name: 'Dev', suffix: ' · Anna Lee-Somerville' })]);
    expect(shown()).toBe(true);

    host.style.width = '300px';
    await vi.waitFor(() => expect(shown()).toBe(false));
    host.style.width = '900px';

    await vi.waitFor(() => expect(shown()).toBe(true));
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

    expect(menuItems().map(item => item.textContent!.trim())).toEqual(['Choose environment…', 'Reload metadata']);
    expect(menuItems()[1].disabled).toBe(true);
  });

  it('asks to sign out of the tab from the menu', () => {
    render([tab('a')]);
    tabs()[0].click();
    fixture.detectChanges();

    menuItems()[2].click();

    expect(asked).toEqual(['sign out']);
  });
});
