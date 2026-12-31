import { FormControl } from '@angular/forms';
import { BehaviorSubject } from 'rxjs';
import { ListFilterState, NO_LIST_FILTER } from '../../../models/list-filter';
import {
  FilteredList, SUGGESTION_LIMIT, filterByName, filteredSuggestions$, fullList, listOpened, setTyping, sortByLogicalName, suggestions$
} from './suggestions';

const named = (logicalName: string, displayName = '') => ({ logicalName, displayName });
const logicalNames = (items: { logicalName: string }[]) => items.map(item => item.logicalName);

describe('filterByName ranking (PER-152)', () => {
  it('puts the exact logical name first, then starts with, then contains, then a display name', () => {
    const items = sortByLogicalName([
      named('cityname'), named('namespace'), named('name'), named('firstname'), named('title', 'The Name'), named('aname'), named('nameplate')
    ]);

    expect(logicalNames(filterByName(items, 'name'))).toEqual(['name', 'nameplate', 'namespace', 'aname', 'cityname', 'firstname', 'title']);
  });

  it('ignores the case of the text, the logical name and the display name', () => {
    const items = sortByLogicalName([named('Account', 'Company'), named('xaccount'), named('other', 'ACCOUNT list')]);

    expect(logicalNames(filterByName(items, 'ACCOUNT'))).toEqual(['Account', 'xaccount', 'other']);
  });

  it('orders by logical name inside one rank', () => {
    const items = sortByLogicalName([named('name3'), named('name1'), named('name2')]);

    expect(logicalNames(filterByName(items, 'name'))).toEqual(['name1', 'name2', 'name3']);
  });

  it('finds an exact match that stands after the limit in the order of the API', () => {
    const api = [...Array.from({ length: 80 }, (_, index) => named(`zname${index}`)), named('name')];

    expect(logicalNames(filterByName(sortByLogicalName(api), 'name'))[0]).toBe('name');
  });

  it('cuts to the limit after the ranking, and drops hidden items before it', () => {
    const items = sortByLogicalName([...Array.from({ length: 60 }, (_, index) => named(`a${String(index).padStart(2, '0')}`)), named('a')]);

    const found = logicalNames(filterByName(items, 'a', new Set(['a'])));

    expect(found.length).toBe(SUGGESTION_LIMIT);
    expect(found).not.toContain('a');
    expect(found[0]).toBe('a00');
  });

  it('lists everything in the order of the names for an empty text', () => {
    expect(logicalNames(filterByName(sortByLogicalName([named('b'), named('a')]), ''))).toEqual(['a', 'b']);
  });
});

describe('sortByLogicalName (PER-152)', () => {
  it('sorts a copy and leaves the given list as it is', () => {
    const cached = [named('b'), named('c'), named('a')];
    const before = [...cached];

    const sorted = sortByLogicalName(cached);

    expect(logicalNames(sorted)).toEqual(['a', 'b', 'c']);
    expect(cached).toEqual(before);
    expect(sorted).not.toBe(cached);
  });
});

describe('fullList (PER-152)', () => {
  const items = sortByLogicalName([named('zip'), named('name2'), named('city'), named('name')]);

  it('puts the current value first and the rest in the order of the names', () => {
    expect(logicalNames(fullList(items, 'name2'))).toEqual(['name2', 'city', 'name', 'zip']);
  });

  it('knows the current value in any case, and by the logical name only', () => {
    expect(logicalNames(fullList([named('x', 'Name'), named('name')], ' NAME '))).toEqual(['name', 'x']);
    expect(logicalNames(fullList([named('x', 'Name'), named('y')], 'name'))).toEqual(['x', 'y']);
  });

  it('keeps the order when the value is empty or not in the list', () => {
    expect(logicalNames(fullList(items, ''))).toEqual(['city', 'name', 'name2', 'zip']);
    expect(logicalNames(fullList(items, 'missing'))).toEqual(['city', 'name', 'name2', 'zip']);
  });

  it('keeps the current value inside the limit, and leaves out hidden items', () => {
    const many = sortByLogicalName(Array.from({ length: 80 }, (_, index) => named(`a${String(index).padStart(2, '0')}`)));

    const shown = logicalNames(fullList(many, 'a79', new Set(['a00'])));

    expect(shown.length).toBe(SUGGESTION_LIMIT);
    expect(shown.slice(0, 2)).toEqual(['a79', 'a01']);
    expect(shown).not.toContain('a00');
  });
});

describe('suggestions$', () => {
  const items = [named('name'), named('city')];

  function follow(control: FormControl, source = new BehaviorSubject(items)) {
    const results: string[][] = [];
    suggestions$(control, source).subscribe(found => results.push(logicalNames(found)));
    return results;
  }

  it('is the full list while the user does not type, whatever the control holds', () => {
    const control = new FormControl('city');
    const results = follow(control);

    control.setValue('nam');

    expect(results[results.length - 1]).toEqual(['city', 'name']);
  });

  it('filters by the text typed so far', () => {
    const control = new FormControl('');
    const results = follow(control);

    setTyping(control, true);
    control.setValue('cit');

    expect(results[results.length - 1]).toEqual(['city']);
  });

  it('is full again when the typing stops', () => {
    const control = new FormControl('');
    const results = follow(control);
    setTyping(control, true);
    control.setValue('cit');

    setTyping(control, false);

    expect(results[results.length - 1]).toEqual(['city', 'name']);
  });

  it('puts the value of the control first in the full list, also after a pick', () => {
    const control = new FormControl('city');
    const results = follow(control);
    expect(results[results.length - 1]).toEqual(['city', 'name']);

    control.setValue('name');

    expect(results[results.length - 1]).toEqual(['name', 'city']);
  });

  it('starts a late subscriber from the text the control holds then, filtered only when it is typed', () => {
    const control = new FormControl('name');
    const suggestions = suggestions$(control, new BehaviorSubject(items));

    control.setValue('cit');
    let late!: string[];
    suggestions.subscribe(found => late = logicalNames(found));
    expect(late).toEqual(['city', 'name']);

    setTyping(control, true);
    let typed!: string[];
    suggestions.subscribe(found => typed = logicalNames(found));
    expect(typed).toEqual(['city']);
  });

  it('filters from the first typed character also when the list opens after the typed text was reported', () => {
    // The autocomplete reports a typed text and opens the list after it, when the list was closed
    const control = new FormControl('name');
    const suggestions = suggestions$(control, new BehaviorSubject(items));

    setTyping(control, true);
    control.setValue('c');
    let opened!: string[];
    suggestions.subscribe(found => opened = logicalNames(found));

    expect(opened).toEqual(['city']);
  });

  it('reads the control again when the list opens, as the node changes it without an event', () => {
    const control = new FormControl('name');
    const results = follow(control);

    control.setValue('city', { emitEvent: false });
    listOpened(control);

    expect(results[results.length - 1]).toEqual(['city', 'name']);
  });

  it('does not change the list it is given', () => {
    const cached = [named('name'), named('city')];
    follow(new FormControl(''), new BehaviorSubject(cached));

    expect(logicalNames(cached)).toEqual(['name', 'city']);
  });

  it('sorts the list once when it arrives, not for every letter', () => {
    const control = new FormControl('');
    const source = new BehaviorSubject(items);
    const sort = vi.spyOn(Array.prototype, 'sort');
    follow(control, source);
    setTyping(control, true);
    const sorted = vi.mocked(sort).mock.calls.length;

    control.setValue('c');
    control.setValue('ci');

    expect(sorted).toBeGreaterThan(0);
    expect(vi.mocked(sort).mock.calls.length).toBe(sorted);
  });
});

describe('filteredSuggestions$ (PER-358)', () => {
  const items = [named('account'), named('accountleads'), named('contact'), named('lead')];
  const filter = (...hidden: string[]): ListFilterState => ({ ...NO_LIST_FILTER, status: 'on', hidden: new Set(hidden) });

  function follow(control: FormControl, filter$: BehaviorSubject<ListFilterState>, duplicates: string[] = []) {
    let latest!: FilteredList<{ logicalName: string; displayName: string }>;
    filteredSuggestions$(control, new BehaviorSubject(items), filter$, new BehaviorSubject(new Set(duplicates)))
      .subscribe(list => latest = list);
    return () => ({ shown: logicalNames(latest.items), hidden: latest.filter.hidden, empty: latest.filter.empty });
  }

  it('leaves out what the filter hides and counts it, but keeps the value of the field', () => {
    const list = follow(new FormControl('lead'), new BehaviorSubject(filter('account', 'lead')));

    expect(list()).toEqual({ shown: ['lead', 'accountleads', 'contact'], hidden: 1, empty: false });
  });

  it('counts only the matches of the typed text, and still keeps the value the field had', () => {
    const control = new FormControl('lead');
    const list = follow(control, new BehaviorSubject(filter('account', 'accountleads', 'contact', 'lead')));

    setTyping(control, true);
    control.setValue('acc');
    expect(list()).toEqual({ shown: [], hidden: 2, empty: true });

    control.setValue('lea');
    expect(list()).toEqual({ shown: ['lead'], hidden: 1, empty: false });
  });

  it('does not count what is left out as a duplicate anyway', () => {
    const list = follow(new FormControl(''), new BehaviorSubject(filter('account', 'contact')), ['account']);

    expect(list()).toEqual({ shown: ['accountleads', 'lead'], hidden: 1, empty: false });
  });

  it('follows the filter while the list is open', () => {
    const filter$ = new BehaviorSubject(filter('account'));
    const list = follow(new FormControl(''), filter$);

    filter$.next(NO_LIST_FILTER);

    expect(list()).toEqual({ shown: ['account', 'accountleads', 'contact', 'lead'], hidden: 0, empty: false });
  });

  it('counts over the whole list, before the limit', () => {
    const many = Array.from({ length: 70 }, (_, index) => named(`a${String(index).padStart(2, '0')}`));
    let hidden = 0;
    filteredSuggestions$(new FormControl(''), new BehaviorSubject(many), new BehaviorSubject(filter('a68', 'a69')))
      .subscribe(list => hidden = list.filter.hidden);

    expect(hidden).toBe(2);
  });
});
