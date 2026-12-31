import { LiveAnnouncer } from '@angular/cdk/a11y';
import { Injectable, inject } from '@angular/core';
import {
  EMPTY, Observable, Subject, catchError, combineLatest, defer, distinctUntilChanged, map, merge, of, startWith, switchMap, tap
} from 'rxjs';
import { EnvironmentModel } from 'src/app/models/environment-model';
import { ListFilterSettingsService } from 'src/app/services/list-filter-settings.service';
import { SessionStore } from 'src/app/services/session-store';
import { SignInState } from '../../../tabs/sign-in-state';
import {
  ListFilter, ListFilterChoice, ListFilterState, ListFilterStatus, ListKind, NO_LIST_FILTER, SolutionContent, filterName, hasListedColumnsOnly, hasProperties, hiddenColumns,
  hiddenTables, shortFilterName, touches
} from '../models/list-filter';
import { SolutionEntityService } from './entity-services/solution-entity.service';

const NOTHING: ReadonlySet<string> = new Set<string>();

const stateOf = (status: ListFilterStatus, name = '', shortName = '', hidden = NOTHING): ListFilterState =>
  ({ status, name, shortName, hidden });

/** Emits `placeholder` first only when the source has nothing to give at once: a cached answer comes without it. */
function unlessReady<T>(source$: Observable<T>, placeholder: T): Observable<T> {
  return defer(() => {
    let spoke = false;
    return merge(
      source$.pipe(tap(() => spoke = true)),
      defer(() => spoke ? EMPTY : of(placeholder)));
  });
}

/** What the applied filter hides: the logical names, or `missing` when the solution or publisher is gone. */
type Applied = ReadonlySet<string> | 'missing';

/** The filter of the table and column lists for the environment of this tab. */
@Injectable()
export class ListFilterService {
  private readonly settings = inject(ListFilterSettingsService);
  private readonly session = inject(SessionStore);
  private readonly data = inject(SolutionEntityService);
  private readonly signInState = inject(SignInState);
  private readonly announcer = inject(LiveAnnouncer);

  private readonly retry$ = new Subject<void>();

  /** The dialog of the filter is about to open: the list of the focused field closes and stays closed. */
  readonly dialogOpening$ = new Subject<void>();

  private readonly environmentFilter$: Observable<{ environment: EnvironmentModel, filter: ListFilter | undefined } | null> =
    this.session.environment$.pipe(switchMap(environment => !environment
      ? of(null)
      : this.settings.filter$(environment).pipe(map(filter => ({ environment, filter })))));

  /** The name of the filter while it is turned on, empty while it is not. */
  readonly activeName$: Observable<string> = this.environmentFilter$.pipe(
    map(current => current?.filter?.on ? shortFilterName(current.filter) : ''),
    distinctUntilChanged());

  /** The choice of the active environment, undefined while there is none. */
  get filter(): ListFilter | undefined {
    const { environment } = this.session;
    return environment ? this.settings.filterOf(environment) : undefined;
  }

  /** The filter of the lists of tables, also of the relationships. */
  tables$(): Observable<ListFilterState> {
    return this.state$('tables', filter => this.hiddenTables$(filter));
  }

  /**
   * The filter of the column list of a table. Null while the list has no table: nothing is hidden, and the state
   * still says whether the filter is applied.
   */
  columns$(table: string | null): Observable<ListFilterState> {
    return this.state$('columns', filter => this.hiddenColumns$(filter, table));
  }

  apply(choice: ListFilterChoice): void {
    this.save({ source: choice.source, tables: choice.tables, columns: choice.columns, on: true });
    void this.announcer.announce(`List filter on: ${shortFilterName(choice)}`);
  }

  turnOn(): void {
    const { filter } = this;
    if (filter) this.apply(filter);
  }

  /** The choice is kept, so that one press brings it back. */
  turnOff(): void {
    const { filter } = this;
    if (!filter?.on) return;

    this.save({ ...filter, on: false });
    void this.announcer.announce('List filter off');
  }

  retry(): void {
    this.retry$.next();
  }

  private save(filter: ListFilter): void {
    const { environment } = this.session;
    if (environment) this.settings.setFilter(environment, filter);
  }

  private state$(kind: ListKind, applied: (filter: ListFilter) => Observable<Applied>): Observable<ListFilterState> {
    return this.environmentFilter$.pipe(switchMap(current => {
      if (!current) return of(NO_LIST_FILTER);
      const { filter } = current;
      if (!filter || !touches(filter, kind)) return of(stateOf('none'));
      const name = filterName(filter, kind);
      const shortName = shortFilterName(filter);
      const state = (status: ListFilterStatus, hidden = NOTHING) => stateOf(status, name, shortName, hidden);
      if (!filter.on) return of(state('off'));

      const attempt$ = merge(this.retry$, this.data.changes$).pipe(startWith(undefined), switchMap(() => unlessReady(
        applied(filter).pipe(
          map(result => result === 'missing' ? state('missing') : state('on', result)),
          catchError(error => {
            console.error('Error loading the list filter:', error);
            return of(state('failed'));
          })),
        state('loading'))));

      // A request that needs a sign-in waits without a word: the tab knows that it does
      return combineLatest([attempt$, this.signInState.needed$]).pipe(
        map(([current, signInNeeded]) => current.status === 'loading' && signInNeeded ? state('sign-in') : current));
    }));
  }

  /** Null without a source. */
  private content$({ source }: ListFilter): Observable<SolutionContent | null | 'missing'> {
    if (!source) return of(null);

    return this.data.getSolutions().pipe(switchMap(solutions => {
      const exists = source.kind === 'solution'
        ? solutions.some(solution => solution.id === source.id)
        : solutions.some(solution => solution.publisher?.id === source.id);
      return exists ? this.data.getContent(source) : of('missing' as const);
    }));
  }

  private hiddenTables$(filter: ListFilter): Observable<Applied> {
    return this.content$(filter).pipe(switchMap((content): Observable<Applied> => content === 'missing'
      ? of('missing')
      : this.data.getTableProperties().pipe(map(tables => hiddenTables(tables, filter.tables, content)))));
  }

  private hiddenColumns$(filter: ListFilter, table: string | null): Observable<Applied> {
    return this.content$(filter).pipe(switchMap((content): Observable<Applied> => {
      if (content === 'missing') return of('missing');
      if (!table) return of(NOTHING);

      return this.listedOnly$(content, table).pipe(switchMap(listedOnly => !listedOnly && !hasProperties(filter.columns)
        ? of(NOTHING)
        : this.data.getColumnProperties(table).pipe(map(columns => hiddenColumns(columns, filter.columns, content, listedOnly)))));
    }));
  }

  /** Whether the content holds only some columns of the table. */
  private listedOnly$(content: SolutionContent | null, table: string): Observable<boolean> {
    if (!content) return of(false);

    const wanted = table.toLowerCase();
    return this.data.getTableProperties().pipe(map(tables => {
      const properties = tables.find(candidate => candidate.logicalName.toLowerCase() === wanted);
      return !!properties && hasListedColumnsOnly(content, properties.metadataId);
    }));
  }
}
