import { Observable, Subject, map, shareReplay, take, takeUntil } from 'rxjs';
import { ListFilterState } from '../models/list-filter';
import { ListFilterService } from '../services/list-filter.service';
import { HiddenNames, NameFilter } from './attribute-value-completion';

/**
 * The filter of the lists for the names the editor offers. A suggestion does not wait for it: it takes what is known
 * now. The stream of a list stays subscribed, so what was still loading is there for the next suggestion.
 */
export class EditorNameFilter implements NameFilter {
  private readonly states = new Map<string, Observable<ListFilterState>>();
  private readonly disposed$ = new Subject<void>();

  constructor(private readonly listFilter: Pick<ListFilterService, 'tables$' | 'columns$'>, readonly open: () => void) {}

  hidden(table: string | null): Observable<HiddenNames> {
    const key = table?.trim().toLowerCase() ?? '';
    let state$ = this.states.get(key);
    if (!state$) {
      state$ = (table === null ? this.listFilter.tables$() : this.listFilter.columns$(key))
        .pipe(takeUntil(this.disposed$), shareReplay({ bufferSize: 1, refCount: false }));
      state$.subscribe();
      this.states.set(key, state$);
    }
    return state$.pipe(take(1), map(({ hidden, shortName }) => ({ hidden, name: shortName })));
  }

  dispose(): void {
    this.disposed$.next();
  }
}
