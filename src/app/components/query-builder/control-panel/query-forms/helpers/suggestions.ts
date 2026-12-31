import { DestroyRef } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AbstractControl } from '@angular/forms';
import { BehaviorSubject, Observable, Subject, combineLatest, defer, merge, of } from 'rxjs';
import { map, scan, shareReplay, startWith } from 'rxjs/operators';
import { ListFilterState, ListFilterView, NO_LIST_FILTER } from '../../../models/list-filter';

const EMPTY: ReadonlySet<string> = new Set<string>();

/** The most options an autocomplete list shows. */
export const SUGGESTION_LIMIT = 50;

interface NamedModel {
  logicalName: string;
  displayName: string;
}

/** How well a name matches the typed text (lower case): 0 is the best. Undefined for no match. */
export function matchRank(name: string, text: string): 0 | 1 | 2 | undefined {
  const lower = (name ?? '').toLowerCase();
  if (lower === text) {
    return 0;
  }
  if (lower.startsWith(text)) {
    return 1;
  }
  return lower.includes(text) ? 2 : undefined;
}

/** A copy of the list in the order of the logical names. Sorting here once keeps the filter below a single pass. */
export function sortByLogicalName<T extends NamedModel>(items: T[]): T[] {
  const keyed = items.map(item => ({ item, key: item.logicalName.toLowerCase() }));
  keyed.sort((a, b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
  return keyed.map(entry => entry.item);
}

function rankOf(item: NamedModel, text: string): 0 | 1 | 2 | 3 | undefined {
  return matchRank(item.logicalName, text) ?? (item.displayName.toLowerCase().includes(text) ? 3 : undefined);
}

/** The item is one `filterByName` finds for the text (lower case). */
export function matches(item: NamedModel, text: string): boolean {
  return rankOf(item, text) !== undefined;
}

/**
 * First SUGGESTION_LIMIT entities or attributes that match the search text, best match first: the logical name is
 * the text, starts with it, contains it, and last the display name contains it. Within a rank the order of `items`
 * stays, so `items` should come from `sortByLogicalName`.
 * `hidden` (lower case logical names) is applied before the limit, so hidden items never use up its places.
 */
export function filterByName<T extends NamedModel>(items: T[], search: string, hidden: ReadonlySet<string> = EMPTY): T[] {
  const text = (search ?? '').toLowerCase();
  const ranks: T[][] = [[], [], [], []];

  for (const item of items) {
    if (hidden.has(item.logicalName.toLowerCase())) {
      continue;
    }
    const rank = rankOf(item, text);
    if (rank !== undefined) {
      ranks[rank].push(item);
    }
  }

  return ranks.flat().slice(0, SUGGESTION_LIMIT);
}

/**
 * The list of a field the user has not typed in: the current value first, then the rest in the order of `items`.
 * Cut to SUGGESTION_LIMIT after that, so the current value is always in the list.
 */
export function fullList<T extends NamedModel>(items: T[], current: string, hidden: ReadonlySet<string> = EMPTY): T[] {
  const text = (current ?? '').trim().toLowerCase();
  const visible = items.filter(item => !hidden.has(item.logicalName.toLowerCase()));
  const index = text ? visible.findIndex(item => item.logicalName.toLowerCase() === text) : -1;
  const ordered = index < 0 ? visible : [visible[index], ...visible.slice(0, index), ...visible.slice(index + 1)];

  return ordered.slice(0, SUGGESTION_LIMIT);
}

/** What a list is built from: the text of the field, and whether the user has typed in it since its list opened. */
export interface ListSearch {
  text: string;
  typing: boolean;
}

interface FieldState {
  typing$: BehaviorSubject<boolean>;
  opened$: Subject<void>;
}

const fieldStates = new WeakMap<AbstractControl, FieldState>();

function stateOf(control: AbstractControl): FieldState {
  let state = fieldStates.get(control);
  if (!state) {
    state = { typing$: new BehaviorSubject(false), opened$: new Subject<void>() };
    fieldStates.set(control, state);
  }
  return state;
}

/**
 * Tells the lists whether the user is typing in the field of the control. Typing and picking both change the
 * control, so only the field itself can tell them apart (AutocompleteFieldDirective). While the user is not typing,
 * the list is the full one; it is filtered from the first typed character until the list closes.
 */
export function setTyping(control: AbstractControl, typing: boolean): void {
  const state = stateOf(control);
  if (state.typing$.value !== typing) {
    state.typing$.next(typing);
  }
}

/** The list of the field opens. The node changes the control without an event, so the lists read the control again. */
export function listOpened(control: AbstractControl): void {
  stateOf(control).opened$.next();
}

/** The text of the control and the typing state. A late subscriber starts from what the control holds then. */
export function listSearch$(control: AbstractControl): Observable<ListSearch> {
  const { typing$, opened$ } = stateOf(control);
  const text$ = defer(() => merge(control.valueChanges, opened$).pipe(
    map(() => control.value),
    startWith(control.value)
  ));

  return combineLatest([text$, typing$]).pipe(
    map(([text, typing]) => ({ text: text ?? '', typing }))
  );
}

/** `listSearch$` plus `current`: the text the field held before the user started to type in it. */
export function listSearchWithCurrent$(control: AbstractControl): Observable<ListSearch & { current: string }> {
  return listSearch$(control).pipe(
    scan((previous, search) => ({ ...search, current: search.typing ? previous.current : search.text }),
      { text: '', typing: false, current: '' }));
}

export interface FilteredList<T> {
  items: T[];
  filter: ListFilterView;
}

/**
 * Suggestions for an autocomplete input: follows the typed text, the typing state and the list.
 * The list opens lazily, so every subscriber starts from the text the control holds at that moment.
 * The list is sorted once when it arrives; the copy keeps the cached array as it is.
 * What the filter of the lists hides is left out and counted; the value of the field stays in the list.
 * `duplicates$` is left out without being counted.
 */
export function filteredSuggestions$<T extends NamedModel>(
  control: AbstractControl,
  items$: Observable<T[]>,
  filter$: Observable<ListFilterState>,
  duplicates$: Observable<ReadonlySet<string>> = of(EMPTY)
): Observable<FilteredList<T>> {
  return combineLatest([
    listSearchWithCurrent$(control),
    items$.pipe(map(items => sortByLogicalName(items ?? []))),
    filter$,
    duplicates$
  ]).pipe(
    map(([search, items, filter, duplicates]) => {
      const current = search.current.trim().toLowerCase();
      const typed = search.typing ? search.text.toLowerCase() : '';
      const left = new Set(duplicates);
      let hidden = 0;

      if (filter.hidden.size) {
        for (const item of items) {
          const name = item.logicalName.toLowerCase();
          if (name !== current && filter.hidden.has(name) && !duplicates.has(name)) {
            left.add(name);
            if (matches(item, typed)) hidden++;
          }
        }
      }

      const found = search.typing ? filterByName(items, search.text, left) : fullList(items, search.text, left);
      const { status, name, shortName } = filter;
      return { items: found, filter: { status, name, shortName, hidden, search: search.typing ? search.text : '', empty: !found.length } };
    })
  );
}

/** Suggestions of a list that the filter of the lists does not touch. */
export function suggestions$<T extends NamedModel>(
  control: AbstractControl,
  items$: Observable<T[]>,
  hidden$: Observable<ReadonlySet<string>> = of(EMPTY)
): Observable<T[]> {
  return filteredSuggestions$(control, items$, of(NO_LIST_FILTER), hidden$).pipe(map(list => list.items));
}

/**
 * Starts a list that is rendered lazily (the panel of an autocomplete exists only while it is open) together with
 * its form: the request for the list and its loading flag then behave as when the list was rendered at once.
 * The panel gets the latest suggestions when it opens. Ends when the owner is destroyed.
 */
export function warm$<T>(source$: Observable<T>, destroyRef: DestroyRef): Observable<T> {
  const shared$ = source$.pipe(takeUntilDestroyed(destroyRef), shareReplay({ bufferSize: 1, refCount: false }));
  shared$.subscribe();
  return shared$;
}
