import { AsyncPipe } from '@angular/common';
import {
  ChangeDetectionStrategy, Component, DestroyRef, ElementRef, Injector, afterNextRender, inject, viewChild
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideX } from '@ng-icons/lucide';
import { BrnAutocompleteSearch } from '@spartan-ng/brain/autocomplete';
import { BrnDialogRef } from '@spartan-ng/brain/dialog';
import { HlmAutocompleteImports } from '@spartan-ng/helm/autocomplete';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { HlmDialogImports } from '@spartan-ng/helm/dialog';
import { HlmInputGroupImports } from '@spartan-ng/helm/input-group';
import { HlmSpinner } from '@spartan-ng/helm/spinner';
import { HlmToggleGroupImports } from '@spartan-ng/helm/toggle-group';
import {
  BehaviorSubject, Observable, Subject, catchError, combineLatest, distinctUntilChanged, map, merge, of, shareReplay, startWith,
  switchMap, tap
} from 'rxjs';
import { EnvironmentModel } from 'src/app/models/environment-model';
import { SessionStore } from 'src/app/services/session-store';
import { SessionService } from 'src/app/services/session.service';
import { SignInState } from '../../../tabs/sign-in-state';
import { FloatFieldComponent } from '../../shared/float-field/float-field.component';
import { STATUS_ICONS } from '../../shared/status-icons';
import { AutocompleteFieldDirective } from '../control-panel/query-forms/helpers/autocomplete-field.directive';
import { clearAndFocus, focusKeepingListClosed } from '../control-panel/query-forms/helpers/clear-field';
import { highlightedOption } from '../control-panel/query-forms/helpers/entity-name';
import { listSearch$ } from '../control-panel/query-forms/helpers/suggestions';
import {
  EMPTY_CHOICE, FilterSource, FilterSourceKind, ListFilterChoice, ListKind, PropertyFilter, SolutionContent, hiddenTables, shortFilterName
} from '../models/list-filter';
import { Solution, SolutionEntityService } from '../services/entity-services/solution-entity.service';
import { ListFilterService } from '../services/list-filter.service';
import { SourceOption, canApply, foundOptions, namedOption, sourceOf, sourceOptions, tableCountText } from './list-filter-dialog.model';

export type ListFilterDialogResult = 'choose-environment' | undefined;

const SOURCE_INPUT_ID = 'list-filter-source';

/** What the dialog is set to. Both sources are kept while it is open; the toggle says which one counts. */
interface Draft {
  kind: FilterSourceKind;
  solution: FilterSource | null;
  publisher: FilterSource | null;
  tables: PropertyFilter;
  columns: PropertyFilter;
}

type Request<T> = { status: 'loading' } | { status: 'failed' } | { status: 'ready', value: T };

interface Model {
  view: 'no-environment' | 'sign-in' | 'form';
  environment: EnvironmentModel | null;
  draft: Draft;
  source: FilterSource | null;
  list: Request<{ shown: SourceOption[], more: boolean }>;
  search: string;
  gone: boolean;
  contentFailed: boolean;
  count: { state: 'counting' | 'ready' | 'empty' | 'unknown', text: string };
  canApply: boolean;
  canTurnOff: boolean;
}

function request$<T>(load: () => Observable<T>, again$: Observable<unknown>): Observable<Request<T>> {
  return again$.pipe(startWith(undefined), switchMap(() => load().pipe(
    map((value): Request<T> => ({ status: 'ready', value })),
    catchError(error => {
      console.error('Error loading for the list filter:', error);
      return of<Request<T>>({ status: 'failed' });
    }),
    startWith<Request<T>>({ status: 'loading' }))));
}

/** The source the toggle points at. */
const sourceOfDraft = (draft: Draft) => draft.kind === 'solution' ? draft.solution : draft.publisher;

const choiceOf = (draft: Draft): ListFilterChoice => ({ source: sourceOfDraft(draft), tables: draft.tables, columns: draft.columns });

@Component({
  selector: 'app-list-filter-dialog',
  imports: [
    AsyncPipe, ReactiveFormsModule, NgIcon, HlmAutocompleteImports, HlmButtonImports, HlmDialogImports, HlmInputGroupImports,
    HlmSpinner, HlmToggleGroupImports, FloatFieldComponent, AutocompleteFieldDirective
  ],
  providers: [provideIcons({ lucideX, ...STATUS_ICONS })],
  templateUrl: './list-filter-dialog.component.html',
  host: {
    class: 'flex min-h-0 flex-1 flex-col',
    '(keydown.control.enter)': 'apply()',
    '(keydown.meta.enter)': 'apply()'
  },
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class ListFilterDialogComponent {
  private readonly dialogRef = inject<BrnDialogRef<ListFilterDialogResult>>(BrnDialogRef);
  private readonly listFilter = inject(ListFilterService);
  private readonly data = inject(SolutionEntityService);
  private readonly session = inject(SessionStore);
  private readonly sessionService = inject(SessionService);
  private readonly signInState = inject(SignInState);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly host: HTMLElement = inject(ElementRef).nativeElement;

  private readonly sourceList = viewChild(BrnAutocompleteSearch);
  private readonly sourceField = viewChild(AutocompleteFieldDirective);

  readonly inputId = SOURCE_INPUT_ID;
  readonly kinds: { value: FilterSourceKind, label: string }[] = [{ value: 'solution', label: 'Solution' }, { value: 'publisher', label: 'Publisher' }];
  readonly sides: { key: ListKind, title: string }[] = [{ key: 'tables', title: 'Tables' }, { key: 'columns', title: 'Columns' }];
  readonly properties: { key: keyof PropertyFilter, label: string, options: { value: string, label: string }[] }[] = [
    { key: 'type', label: 'Type', options: [{ value: 'any', label: 'Any' }, { value: 'custom', label: 'Custom' }, { value: 'standard', label: 'Standard' }] },
    { key: 'managed', label: 'Managed', options: [{ value: 'any', label: 'Any' }, { value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }] },
    { key: 'advancedFind', label: 'Advanced find', options: [{ value: 'any', label: 'Any' }, { value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }] }
  ];

  private readonly saved = this.listFilter.filter;
  private readonly draft$ = new BehaviorSubject<Draft>(this.initialDraft());
  readonly source = new FormControl(sourceOfDraft(this.draft$.value)?.name ?? '', { nonNullable: true });
  private readonly retry$ = new Subject<void>();

  readonly signingIn$ = this.sessionService.connecting$;
  readonly signInError$ = new BehaviorSubject<string | null>(null);

  private options: SourceOption[] = [];
  private current: Model | undefined;

  readonly model$: Observable<Model>;

  constructor() {
    const again$ = merge(this.retry$, this.data.changes$);
    const solutions$ = request$(() => this.data.getSolutions(), again$).pipe(shareReplay({ bufferSize: 1, refCount: true }));
    const tables$ = request$(() => this.data.getTableProperties(), again$);
    // Asked for as soon as it is chosen, so that the count and an error show before Apply
    const content$ = this.draft$.pipe(
      map(sourceOfDraft),
      distinctUntilChanged((first, second) => first?.id === second?.id),
      switchMap(source => source
        ? request$(() => this.data.getContent(source), again$)
        : of<Request<SolutionContent | null>>({ status: 'ready', value: null })));

    this.model$ = combineLatest([
      this.session.environment$, this.signInState.needed$, this.draft$, listSearch$(this.source), solutions$, content$, tables$
    ]).pipe(
      map(([environment, signInNeeded, draft, search, solutions, content, tables]): Model => {
        const source = sourceOfDraft(draft);
        this.options = solutions.status === 'ready' ? sourceOptions(solutions.value, draft.kind) : [];
        const gone = !!source && solutions.status === 'ready' && !this.options.some(option => option.id === source.id);
        const choice = choiceOf(draft);

        return {
          view: !environment ? 'no-environment' : signInNeeded ? 'sign-in' : 'form',
          environment,
          draft,
          source,
          list: solutions.status === 'ready'
            ? { status: 'ready', value: foundOptions(this.options, search, source?.id) }
            : solutions,
          search: search.text,
          gone,
          contentFailed: !gone && content.status === 'failed',
          count: this.countOf(draft, content, tables, gone),
          canApply: canApply(choice, this.saved),
          canTurnOff: !!this.saved?.on
        };
      }),
      tap(model => this.current = model),
      // A button that is gone with the state, as Try again, must not leave the focus on the page
      tap(() => this.restoreFocus()));

    afterNextRender(() => this.focusDefault());

    this.source.valueChanges.pipe(takeUntilDestroyed()).subscribe(value => {
      if (!value) this.setSource(null);
    });

    this.host.addEventListener('keydown', this.onSourceKey, true);
    this.destroyRef.onDestroy(() => this.host.removeEventListener('keydown', this.onSourceKey, true));
  }

  private initialDraft(): Draft {
    const { source, tables, columns } = this.saved ?? EMPTY_CHOICE;
    return {
      kind: source?.kind ?? 'solution',
      solution: source?.kind === 'solution' ? source : null,
      publisher: source?.kind === 'publisher' ? source : null,
      tables,
      columns
    };
  }

  private countOf(draft: Draft, content: Request<SolutionContent | null>, tables: Request<Parameters<typeof hiddenTables>[0]>,
    gone: boolean): Model['count'] {
    if (gone) return { state: 'unknown', text: '' };
    if (content.status === 'failed' || tables.status === 'failed') return { state: 'unknown', text: '' };
    if (content.status === 'loading' || tables.status === 'loading') return { state: 'counting', text: 'Counting tables…' };

    const total = tables.value.length;
    const passing = total - hiddenTables(tables.value, draft.tables, content.value).size;
    return { state: passing ? 'ready' : 'empty', text: tableCountText(total, passing) };
  }

  setKind(kind: FilterSourceKind): void {
    this.update({ kind });
    this.source.setValue(sourceOfDraft(this.draft$.value)?.name ?? '', { emitEvent: false });
  }

  setProperty(side: ListKind, key: keyof PropertyFilter, value: unknown): void {
    this.update({ [side]: { ...this.draft$.value[side], [key]: value } });
  }

  pick(option: SourceOption): void {
    this.setSource(sourceOf(this.draft$.value.kind, option));
    this.source.setValue(option.name, { emitEvent: false });
    this.sourceList()?.close();
  }

  clearSource(): void {
    clearAndFocus(this.source, SOURCE_INPUT_ID);
  }

  /** Text that names no option does not stay: the field shows what the filter is set to. */
  onSourceBlur(event: FocusEvent): void {
    const field = event.currentTarget as HTMLElement;
    if (!field.contains(event.relatedTarget as Node | null)) {
      this.takeTypedName();
    }
  }

  retry(): void {
    this.retry$.next();
  }

  apply(): void {
    this.takeTypedName();
    const choice = choiceOf(this.draft$.value);
    if (!canApply(choice, this.saved) || !this.session.environment) return;

    this.listFilter.apply(choice);
    this.dialogRef.close();
  }

  turnOff(): void {
    this.listFilter.turnOff();
    this.dialogRef.close();
  }

  cancel(): void {
    this.dialogRef.close();
  }

  chooseEnvironment(): void {
    this.dialogRef.close('choose-environment');
  }

  signIn(environment: EnvironmentModel): void {
    this.signInError$.next(null);
    this.sessionService.signInTo(environment).pipe(
      catchError(error => of({ success: false, error: error?.message as string })),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe(result => {
      if (!result.success) {
        this.signInError$.next((result.error || 'Sign-in was not completed.').split('\n')[0]);
        this.restoreFocus();
      }
    });
  }

  nameOf(source: FilterSource): string {
    return shortFilterName({ ...EMPTY_CHOICE, source });
  }

  private takeTypedName(): void {
    const source = sourceOfDraft(this.draft$.value);
    const text = this.source.value;
    if (text === (source?.name ?? '')) return;

    const named = namedOption(this.options, text);
    if (named) {
      this.setSource(sourceOf(this.draft$.value.kind, named));
    }
    this.source.setValue(named?.name ?? sourceOfDraft(this.draft$.value)?.name ?? '', { emitEvent: false });
  }

  private setSource(source: FilterSource | null): void {
    this.update({ [this.draft$.value.kind]: source });
  }

  private update(change: Partial<Draft>): void {
    this.draft$.next({ ...this.draft$.value, ...change });
  }

  // Capture phase, so before the autocomplete: it selects on Enter, and keeps Escape to itself
  private readonly onSourceKey = (event: KeyboardEvent) => {
    const input = (event.target as Element).closest('hlm-autocomplete-search')?.querySelector('input');
    if (!input || event.ctrlKey || event.metaKey) return;

    if (event.key === 'Escape') {
      // The first press closes the list, the next one the dialog
      event.stopPropagation();
      event.preventDefault();
      if (input.getAttribute('aria-expanded') === 'true') {
        this.sourceList()?.close();
      } else {
        this.dialogRef.close();
      }
    } else if (event.key === 'Enter' && event.target === input) {
      const typedWins = this.sourceField()?.keepTypedName(!!namedOption(this.options, this.source.value));
      const highlighted = typedWins ? null : highlightedOption(input, 'data-source-option');
      const option = this.options.find(candidate => candidate.id === highlighted);
      if (option) {
        this.pick(option);
      } else {
        this.takeTypedName();
      }
    }
  };

  private restoreFocus(): void {
    afterNextRender(() => {
      // A lost focus is on an element around the dialog: the body or the dialog container
      if (this.current && document.activeElement?.contains(this.host)) {
        this.focusDefault();
      }
    }, { injector: this.injector });
  }

  // The list stays closed: opened while the dialog still grows, it would be out of place
  private focusDefault(): void {
    focusKeepingListClosed(
      this.host.querySelector<HTMLElement>('[data-autofocus]') ?? this.host.querySelector<HTMLElement>(`#${SOURCE_INPUT_ID}`));
  }
}
