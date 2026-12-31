import { AsyncPipe } from '@angular/common';
import {
  ChangeDetectionStrategy, Component, DestroyRef, ElementRef, Injector, ViewChild, afterNextRender, inject
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideSearch, lucideX } from '@ng-icons/lucide';
import { BrnAutocompleteSearch } from '@spartan-ng/brain/autocomplete';
import { BrnCommand, BrnCommandImports } from '@spartan-ng/brain/command';
import { BrnDialogRef, injectBrnDialogContext } from '@spartan-ng/brain/dialog';
import { HlmAutocompleteImports } from '@spartan-ng/helm/autocomplete';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { HlmDialogImports } from '@spartan-ng/helm/dialog';
import { HlmInputGroupImports } from '@spartan-ng/helm/input-group';
import { HlmSpinner } from '@spartan-ng/helm/spinner';
import { HlmToggleGroupImports } from '@spartan-ng/helm/toggle-group';
import {
  BehaviorSubject, Observable, Subject, catchError, combineLatest, distinctUntilChanged, firstValueFrom, map, merge, of,
  startWith, switchMap, tap
} from 'rxjs';
import { EntityModel } from 'src/app/models/incoming/environment/entity-model';
import { EnvironmentModel } from 'src/app/models/environment-model';
import { AuthProvider } from 'src/app/platform/auth-provider';
import { SESSION_ID } from 'src/app/services/session-id';
import { SessionStore } from 'src/app/services/session-store';
import { SessionService } from 'src/app/services/session.service';
import { SignInState } from 'src/app/tabs/sign-in-state';
import { FloatFieldComponent } from '../../shared/float-field/float-field.component';
import { AutocompleteFieldDirective } from '../control-panel/query-forms/helpers/autocomplete-field.directive';
import { clearAndFocus, focusKeepingListClosed } from '../control-panel/query-forms/helpers/clear-field';
import { emptyListReason$, waitsForSignIn$ } from '../control-panel/query-forms/helpers/empty-list-reason';
import { highlightedOption, namesEntity, resolveEntityName } from '../control-panel/query-forms/helpers/entity-name';
import { listOrEmpty$ } from '../control-panel/query-forms/helpers/entity-metadata';
import { filteredSuggestions$, warm$ } from '../control-panel/query-forms/helpers/suggestions';
import { ListFilterFooterComponent } from '../list-filter/list-filter-footer.component';
import { ListFilterView } from '../models/list-filter';
import { ListFilterService } from '../services/list-filter.service';
import { EmptyEntitiesComponent } from '../control-panel/query-forms/shared/empty-entities.component';
import { attributeValue } from '../core/model-node';
import { AttributeNames } from '../models/constants/attribute-names';
import { EntityEntityService } from '../services/entity-services/entity-entity.service';
import { ViewEntityService, isSignInRequired } from '../services/entity-services/view-entity.service';
import { requestErrorText } from '../services/request-error-text';
import { QueryStore } from '../store/query-store';
import {
  ViewGroup, ViewList, ViewModel, isDefaultView, loadErrorTitle, noViewsText, viewTypeLabel, viewsByName, viewsOfGroup
} from './view-list';

export interface OpenViewContext {
  /** Whether the view opens in a new tab: the query of this one is not to be replaced */
  inNewTab: boolean;
}

/** A view that was read, and the session made for the new tab when it opens in one */
export interface OpenedView {
  name: string;
  xml: string;
  sessionId?: string;
}

export type OpenViewResult = OpenedView | 'choose-environment';

type ListState =
  | { kind: 'no-environment' }
  | { kind: 'no-table' }
  | { kind: 'unknown-table', table: string }
  | { kind: 'loading' }
  | { kind: 'sign-in', environment: EnvironmentModel }
  | { kind: 'loaded', list: ViewList };

interface ViewGroupRows {
  id: 'personal' | 'system';
  label: string;
  views: ViewModel[];
}

interface DialogModel {
  state: ListState;
  groups: ViewGroupRows[];
  /** Why there are no rows */
  emptyText: string | null;
  /** Which lists are missing */
  errorTitle: string | null;
  errors: string[];
}

const TABLE_INPUT_ID = 'open-view-table';
const SEARCH_INPUT_ID = 'open-view-search';

/** The table the current query is about, the one the dialog starts with */
function queryTable(store: QueryStore): string {
  const entity = store.state.tree.children.find(child => child.tag === 'entity');
  return (entity && attributeValue(entity, AttributeNames.entityName)) ?? '';
}

@Component({
  selector: 'app-open-view-dialog',
  imports: [
    AsyncPipe,
    ReactiveFormsModule,
    NgIcon,
    BrnCommandImports,
    HlmAutocompleteImports,
    HlmButtonImports,
    HlmDialogImports,
    HlmInputGroupImports,
    HlmSpinner,
    HlmToggleGroupImports,
    FloatFieldComponent,
    AutocompleteFieldDirective,
    EmptyEntitiesComponent,
    ListFilterFooterComponent
  ],
  providers: [provideIcons({ lucideSearch, lucideX })],
  templateUrl: './open-view-dialog.component.html',
  styleUrls: ['./open-view-dialog.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class OpenViewDialogComponent {
  private readonly dialogRef = inject<BrnDialogRef<OpenViewResult>>(BrnDialogRef);
  private readonly context = injectBrnDialogContext<OpenViewContext>();
  private readonly views = inject(ViewEntityService);
  private readonly entityService = inject(EntityEntityService);
  private readonly listFilter = inject(ListFilterService);
  private readonly session = inject(SessionStore);
  private readonly sessionService = inject(SessionService);
  private readonly signInState = inject(SignInState);
  private readonly sessionId = inject(SESSION_ID);
  private readonly authProvider = inject(AuthProvider);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly host: HTMLElement = inject(ElementRef).nativeElement;
  private destroyed = false;

  @ViewChild(BrnCommand) private readonly command?: BrnCommand;
  @ViewChild(BrnAutocompleteSearch) private readonly tableList?: BrnAutocompleteSearch<string>;
  @ViewChild(AutocompleteFieldDirective) private readonly tableField?: AutocompleteFieldDirective;

  readonly inNewTab = this.context.inNewTab;
  readonly searchInputId = SEARCH_INPUT_ID;
  readonly tableInputId = TABLE_INPUT_ID;
  readonly groupOptions: { value: ViewGroup, label: string }[] =
    [{ value: 'all', label: 'All' }, { value: 'personal', label: 'Personal' }, { value: 'system', label: 'System' }];
  readonly typeLabel = viewTypeLabel;
  readonly isDefault = isDefaultView;
  /** The rows are filtered here: the command only moves through them */
  readonly keepAll = () => true;

  /** The table of the field, once it is picked or the field is left */
  private readonly table$ = new BehaviorSubject(queryTable(inject(QueryStore)));
  readonly table = new FormControl(this.table$.value, { nonNullable: true });
  readonly group$ = new BehaviorSubject<ViewGroup>('all');
  private readonly search$ = new BehaviorSubject('');
  private readonly retry$ = new Subject<void>();

  readonly opening$ = new BehaviorSubject<string | null>(null);
  readonly failure$ = new BehaviorSubject<string | null>(null);
  readonly signingIn$ = this.sessionService.connecting$;
  readonly signInError$ = new BehaviorSubject<string | null>(null);

  readonly entitiesLoading$ = new BehaviorSubject(false);
  private readonly entitiesFailed$ = new BehaviorSubject(false);
  /** Null until the list is there: before that no name is wrong */
  private readonly knownEntities$ = new BehaviorSubject<EntityModel[] | null>(null);
  readonly filteredEntities$: Observable<EntityModel[]>;
  readonly entityFilter$: Observable<ListFilterView>;
  readonly entitiesEmptyReason$ = emptyListReason$(
    this.session.environment$.pipe(map(environment => !!environment)),
    waitsForSignIn$(this.signInState.needed$, this.knownEntities$), this.entitiesLoading$, this.entitiesFailed$);

  readonly model$: Observable<DialogModel>;

  constructor() {
    this.destroyRef.onDestroy(() => this.destroyed = true);

    const entities$ = listOrEmpty$(() => this.entityService.getEntities(this.entitiesLoading$), {
      empty: [] as EntityModel[],
      loading$: this.entitiesLoading$,
      failed$: this.entitiesFailed$,
      retryOn$: this.entityService.changes$
    }, 'of entities').pipe(tap(entities => this.knownEntities$.next(
      this.entitiesFailed$.value || !this.session.environment ? null : entities)));
    const list$ = warm$(filteredSuggestions$(this.table, entities$, this.listFilter.tables$()), this.destroyRef);
    this.filteredEntities$ = list$.pipe(map(list => list.items));
    this.entityFilter$ = list$.pipe(map(list => list.filter));

    this.model$ = combineLatest([this.listState$(), this.group$, this.search$]).pipe(
      map(([state, group, search]) => toModel(state, group, search)),
      // The first row is the active one, also after the rows changed
      tap(() => afterNextRender(() => this.activateFirstRow(), { injector: this.injector })),
      tap(() => this.restoreFocus()));

    afterNextRender(() => this.focusDefault());
    this.session.signInCompleted$.pipe(takeUntilDestroyed()).subscribe(() => this.failure$.next(null));
    this.host.addEventListener('keydown', this.onTableKey, true);
    this.destroyRef.onDestroy(() => this.host.removeEventListener('keydown', this.onTableKey, true));
  }

  private listState$(): Observable<ListState> {
    const target$ = combineLatest([this.table$, this.knownEntities$]).pipe(
      map(([table, known]) => ({
        table: known ? resolveEntityName(table, known) : table,
        unknown: !!table && !!known && !namesEntity(table, known)
      })),
      distinctUntilChanged((first, second) => first.table === second.table && first.unknown === second.unknown));
    const reload$ = merge(this.retry$, this.session.signInCompleted$).pipe(startWith(undefined));

    return combineLatest([this.session.environment$, target$, reload$]).pipe(
      switchMap(([environment, { table, unknown }]): Observable<ListState> => {
        if (!environment) return of({ kind: 'no-environment' });
        if (!table) return of({ kind: 'no-table' });
        if (unknown) return of({ kind: 'unknown-table', table });

        return this.views.list(table).pipe(
          map((list): ListState => ({ kind: 'loaded', list })),
          catchError((error): Observable<ListState> => of(isSignInRequired(error)
            ? { kind: 'sign-in', environment }
            : {
              kind: 'loaded',
              list: { views: [], personalError: requestErrorText(error), systemError: requestErrorText(error) }
            })),
          startWith<ListState>({ kind: 'loading' }));
      }));
  }

  setSearch(search: string): void {
    this.search$.next(search);
  }

  retry(): void {
    this.retry$.next();
  }

  signIn(environment: EnvironmentModel): void {
    this.signInError$.next(null);
    this.sessionService.signInTo(environment).pipe(
      catchError(error => of({ success: false, error: error?.message as string })),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe(result => {
      if (!result.success) {
        this.signInError$.next((result.error || 'Sign-in was not completed.').split('\n')[0]);
        // The button was disabled meanwhile, and a disabled button loses the focus
        this.restoreFocus();
      }
    });
  }

  chooseEnvironment(): void {
    this.dialogRef.close('choose-environment');
  }

  pickTable(name: string): void {
    this.commitTable(name);
    this.focusSearch();
  }

  clearTable(): void {
    clearAndFocus(this.table, TABLE_INPUT_ID);
    this.commitTable('');
  }

  onTableBlur(event: FocusEvent): void {
    const field = event.currentTarget as HTMLElement;
    if (!field.contains(event.relatedTarget as Node | null)) {
      this.commitTable(this.table.value);
    }
  }

  private commitTable(text: string): void {
    const name = resolveEntityName(text, this.knownEntities$.value ?? []);
    if (name !== this.table.value) {
      this.table.setValue(name);
    }
    if (name !== this.table$.value) {
      this.command?.search.set('');
      this.search$.next('');
      this.failure$.next(null);
      this.table$.next(name);
    }
  }

  private focusSearch(): void {
    afterNextRender(() => this.find(`#${SEARCH_INPUT_ID}`)?.focus(), { injector: this.injector });
  }

  /** Gives the focus back to the dialog when the control that had it is gone */
  private restoreFocus(): void {
    afterNextRender(() => {
      // A lost focus is on an element around the dialog: the body or the dialog container
      if (document.activeElement?.contains(this.host)) {
        this.focusDefault();
      }
    }, { injector: this.injector });
  }

  // The table list stays closed: opened while the dialog still grows, it would be out of place
  private focusDefault(): void {
    focusKeepingListClosed(
      this.find('[data-autofocus]') ?? this.find(`#${SEARCH_INPUT_ID}`) ?? this.find(`#${TABLE_INPUT_ID}`));
  }

  private find(selector: string): HTMLElement | null {
    return this.host.querySelector<HTMLElement>(selector);
  }

  // Capture phase, so before the autocomplete: it selects on Enter, and keeps Escape to itself,
  // also when the focus is on the clear button of the field
  private readonly onTableKey = (event: KeyboardEvent) => {
    const target = event.target as Element;
    const input = target.closest('hlm-autocomplete-search')?.querySelector('input');
    if (!input) return;

    if (event.key === 'Escape') {
      // The first press closes the list, the next one the dialog
      event.stopPropagation();
      event.preventDefault();
      if (input.getAttribute('aria-expanded') === 'true') {
        this.tableList?.close();
      } else {
        this.dialogRef.close();
      }
    } else if (event.key === 'Enter' && target === input) {
      const text = this.table.value;
      const typedWins = this.tableField?.keepTypedName(namesEntity(text, this.knownEntities$.value ?? []));
      const highlighted = typedWins ? null : highlightedOption(input, 'data-entity-option');
      this.pickTable(highlighted ?? text);
    }
  };

  private activateFirstRow(): void {
    this.command?.keyManager.setFirstItemActive();
    const list = this.host.querySelector('[brnCommandList]');
    if (list) list.scrollTop = 0;
  }

  async open(view: ViewModel): Promise<void> {
    if (this.opening$.value) return;
    this.opening$.next(view.id);
    this.failure$.next(null);

    try {
      // Null once the dialog is closed
      const xml = await firstValueFrom(
        this.views.fetchXml(view).pipe(takeUntilDestroyed(this.destroyRef)), { defaultValue: null });
      if (xml === null) return;

      let sessionId: string | undefined;
      if (this.inNewTab) {
        sessionId = crypto.randomUUID();
        await this.authProvider.copySession(this.sessionId, sessionId);
        // A session without a tab would come back as one at the next start
        if (this.destroyed) {
          await this.authProvider.closeSession(sessionId);
          return;
        }
      }
      this.dialogRef.close({ name: view.name, xml, ...(sessionId && { sessionId }) });
    } catch (error) {
      this.opening$.next(null);
      this.failure$.next(requestErrorText(error));
      // The list then shows that a sign-in is needed
      if (isSignInRequired(error)) {
        this.retry();
      }
    }
  }
}

function toModel(state: ListState, group: ViewGroup, search: string): DialogModel {
  if (state.kind !== 'loaded') {
    return { state, groups: [], emptyText: null, errorTitle: null, errors: [] };
  }

  const shown = viewsByName(viewsOfGroup(state.list.views, group), search);
  const groups: ViewGroupRows[] = [
    { id: 'personal', label: 'Personal views', views: shown.filter(view => view.personal) },
    { id: 'system', label: 'System views', views: shown.filter(view => !view.personal) }
  ];
  const { personalError, systemError } = state.list;

  return {
    state,
    groups: groups.filter(rows => rows.views.length),
    emptyText: noViewsText(state.list, group, search),
    errorTitle: loadErrorTitle(state.list),
    errors: [...new Set([personalError, systemError].filter(Boolean) as string[])]
  };
}
