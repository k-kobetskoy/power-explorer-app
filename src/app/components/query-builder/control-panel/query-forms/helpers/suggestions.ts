import { DestroyRef } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AbstractControl } from '@angular/forms';
import { Observable, combineLatest, defer, of } from 'rxjs';
import { map, shareReplay, startWith } from 'rxjs/operators';

const EMPTY: ReadonlySet<string> = new Set<string>();

/** The most options an autocomplete list shows. */
export const SUGGESTION_LIMIT = 50;

interface NamedModel {
  logicalName: string;
  displayName: string;
}

/**
 * First SUGGESTION_LIMIT entities or attributes whose logical or display name contains the search text.
 * `hidden` (lower case logical names) is applied before the limit, so hidden items never use up its places.
 */
export function filterByName<T extends NamedModel>(items: T[], search: string, hidden: ReadonlySet<string> = EMPTY): T[] {
  const text = (search ?? '').toLowerCase();

  return items
    .filter(item => !hidden.has(item.logicalName.toLowerCase()))
    .filter(item =>
      item.logicalName.toLowerCase().includes(text) ||
      item.displayName.toLowerCase().includes(text))
    .slice(0, SUGGESTION_LIMIT);
}

/**
 * Suggestions for an autocomplete input: follows both the typed text and the list.
 * The list opens lazily, so every subscriber starts from the text the control holds at that moment.
 */
export function suggestions$<T extends NamedModel>(
  control: AbstractControl,
  items$: Observable<T[]>,
  hidden$: Observable<ReadonlySet<string>> = of(EMPTY)
): Observable<T[]> {
  return combineLatest([
    defer(() => control.valueChanges.pipe(startWith(control.value))),
    items$,
    hidden$
  ]).pipe(
    map(([search, items, hidden]) => filterByName(items, search, hidden))
  );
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
