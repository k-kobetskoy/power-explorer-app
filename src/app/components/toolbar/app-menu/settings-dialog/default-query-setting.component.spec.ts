import { ComponentFixture, TestBed } from '@angular/core/testing';
import { DEFAULT_QUERY_STORAGE_KEY, DefaultQueryService } from 'src/app/services/default-query.service';
import { CurrentQuery, TabCommands } from 'src/app/tabs/tab-commands';
import { DefaultQuerySettingComponent } from './default-query-setting.component';

describe('Default query setting (PER-356)', () => {
  const tabQuery = '<fetch><entity name="account" /></fetch>';
  const saved = '<fetch><entity name="contact" /></fetch>';

  let fixture: ComponentFixture<DefaultQuerySettingComponent>;

  afterEach(() => {
    fixture.destroy();
    localStorage.removeItem(DEFAULT_QUERY_STORAGE_KEY);
  });

  function show(current: CurrentQuery = { xml: tabQuery }, stored?: string): void {
    if (stored) localStorage.setItem(DEFAULT_QUERY_STORAGE_KEY, stored);
    TestBed.configureTestingModule({ imports: [DefaultQuerySettingComponent] });
    TestBed.inject(TabCommands).actions = { currentQuery: () => current } as TabCommands['actions'];
    fixture = TestBed.createComponent(DefaultQuerySettingComponent);
    fixture.detectChanges();
  }

  const element = () => fixture.nativeElement as HTMLElement;
  const button = (label: string) => Array.from(element().querySelectorAll('button'))
    .find(candidate => candidate.textContent!.trim() === label)!;
  const click = (label: string) => {
    button(label).click();
    fixture.detectChanges();
  };
  const xml = () => element().querySelector('pre')?.textContent;
  const stored = () => TestBed.inject(DefaultQueryService).query?.xml ?? null;
  const status = () => element().querySelector('[role="status"]')!.textContent!.replace(/\s+/g, ' ').trim();

  it('takes the query of the tab and shows it', () => {
    show();
    expect(xml()).toBeUndefined();

    click('Use current query');

    expect(stored()).toBe(tabQuery);
    expect(xml()).toBe(tabQuery);
    expect(button('Remove')).toBeTruthy();
    expect(status()).toBe('');
  });

  it('removes it, and Undo puts it back, with the focus kept in the window', () => {
    show({ xml: tabQuery }, saved);

    click('Remove');
    expect(stored()).toBeNull();
    expect(status()).toBe('Default query removed. Undo');
    expect(document.activeElement).toBe(button('Use current query'));

    click('Undo');
    expect(stored()).toBe(saved);
    expect(status()).toBe('');
    expect(document.activeElement).toBe(button('Replace with current'));
  });

  it('replaces it, and Undo puts the old one back', () => {
    show({ xml: tabQuery }, saved);

    click('Replace with current');
    expect(stored()).toBe(tabQuery);
    expect(status()).toBe('Default query replaced. Undo');

    click('Undo');
    expect(stored()).toBe(saved);
  });

  it('says why a tab gives no query', () => {
    show({ reason: 'unparsed' });

    const take = button('Use current query');
    expect(take.getAttribute('aria-disabled')).toBe('true');
    expect(element().querySelector('#' + take.getAttribute('aria-describedby'))!.textContent!.trim())
      .toBe('The XML editor has unparsed edits. Press Parse first.');

    click('Use current query');
    expect(stored()).toBeNull();
  });

  it('shows a query that cannot be read, with the line of the error', () => {
    show({ xml: tabQuery }, '<fetch>\n<entity name="account">');

    expect(element().textContent).toContain('This query cannot be read, so new tabs start with an empty query.');
    expect(element().textContent).toMatch(/Line \d+:/);
    expect(xml()).toBe('<fetch>\n<entity name="account">');
  });
});
