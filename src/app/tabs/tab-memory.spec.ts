import { TestBed } from '@angular/core/testing';
import { removeAttribute, setAttribute } from '../components/query-builder/core/field-commands';
import { render } from '../components/query-builder/core/render';
import { removeNode } from '../components/query-builder/core/structure-commands';
import { SavedQueryLinkState } from '../components/query-builder/saved-queries/saved-query-link';
import { provideQueryBuilderTesting } from '../components/query-builder/services/query-builder-test-providers';
import { QueryStore } from '../components/query-builder/store/query-store';
import { DEFAULT_QUERY_STORAGE_KEY, DefaultQueryService } from '../services/default-query.service';
import { TabMemory } from './tab-memory';
import { TabScreen } from './tab-screen';

describe('TabMemory with a default query (PER-356)', () => {
  const saved = '<fetch top="5"><entity name="contact"><attribute name="fullname" /></entity></fetch>';

  afterEach(() => localStorage.removeItem(DEFAULT_QUERY_STORAGE_KEY));

  /** A tab as after a start of the app */
  function startTab() {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [...provideQueryBuilderTesting(), TabMemory, TabScreen, SavedQueryLinkState] });
    const memory = TestBed.inject(TabMemory);
    const store = TestBed.inject(QueryStore);
    const screen = TestBed.inject(TabScreen);
    const savedQueryLink = TestBed.inject(SavedQueryLinkState);
    const oneLine = () => render(store.state.tree).text.replace(/\s*\n\s*/g, '');
    const open = () => {
      screen.show('builder');
      memory.loaded();
    };
    const empty = () => {
      const { tree } = store.state;
      store.dispatch(removeAttribute(tree.id, 'top'));
      store.dispatch(removeAttribute(tree.children[0].id, 'name'));
      tree.children[0].children.forEach(child => store.dispatch(removeNode(child.id)));
    };
    return { memory, store, screen, savedQueryLink, oneLine, open, empty };
  }

  const setDefault = (xml: string | null) => TestBed.inject(DefaultQueryService).set(xml);

  it('keeps the query of a tab that was not touched, also after the setting changes', () => {
    localStorage.setItem(DEFAULT_QUERY_STORAGE_KEY, saved);
    const first = startTab();
    first.open();
    const entry = first.memory.entry(0)!;

    setDefault('<fetch><entity name="account" /></fetch>');
    const second = startTab();
    second.memory.restore(entry);

    expect(second.oneLine()).toBe(saved);
  });

  it('keeps an emptied tab empty while a default query is set', () => {
    localStorage.setItem(DEFAULT_QUERY_STORAGE_KEY, saved);
    const first = startTab();
    first.open();
    first.savedQueryLink.set({ id: 'q', revision: 1 });
    first.empty();
    const entry = first.memory.entry(0)!;
    const second = startTab();
    second.memory.restore(entry);

    expect(second.oneLine()).toBe('<fetch><entity /></fetch>');
  });

  it('has nothing to keep of a tab on the start screen that holds the default query', () => {
    localStorage.setItem(DEFAULT_QUERY_STORAGE_KEY, saved);
    const { memory, screen } = startTab();
    screen.show('start');
    memory.loaded();

    expect(memory.isBlank).toBe(true);
  });

  it('gives the query of the tab, or why it cannot be taken', () => {
    const { memory, store, screen, open } = startTab();
    screen.show('start');
    expect(memory.currentQuery()).toEqual({ reason: 'none' });

    open();
    expect(memory.currentQuery()).toEqual({ reason: 'none' });

    store.dispatch(setAttribute(store.state.tree.children[0].id, 'name', 'account'));
    expect(memory.currentQuery()).toEqual({ xml: render(store.state.tree).text });
  });
});
