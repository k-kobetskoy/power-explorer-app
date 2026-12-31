import { AsyncPipe } from '@angular/common';
import { ChangeDetectionStrategy, ChangeDetectorRef, Component, DestroyRef, OnInit, inject, input, output } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { NgIcon } from '@ng-icons/core';
import { HlmAutocompleteImports } from '@spartan-ng/helm/autocomplete';
import { HlmInputGroupImports } from '@spartan-ng/helm/input-group';
import { HlmSpinner } from '@spartan-ng/helm/spinner';
import { Observable, combineLatest } from 'rxjs';
import { map, shareReplay, switchMap } from 'rxjs/operators';
import { ListFilterEmptyPipe } from '../../../list-filter/list-filter-empty.pipe';
import { ListFilterFooterComponent } from '../../../list-filter/list-filter-footer.component';
import { ListFilterState, ListFilterView } from '../../../models/list-filter';
import { ListFilterService } from '../../../services/list-filter.service';
import { FloatFieldComponent } from '../../../../shared/float-field/float-field.component';
import { setAttribute } from '../../../core/field-commands';
import { AttributeNames } from '../../../models/constants/attribute-names';
import { AttributeEntityService } from '../../../services/entity-services/attribute-entity.service';
import { UnparsedEditsService } from '../../../services/unparsed-edits.service';
import { QueryStore } from '../../../store/query-store';
import { AutocompleteFieldDirective } from '../helpers/autocomplete-field.directive';
import { NodeBinding } from '../helpers/node-binding';
import { clearAndFocus } from '../helpers/clear-field';
import { ColumnChoices, ColumnGroup, columnChoices$, filteredGroup, visibleColumns } from '../helpers/column-choices';
import { QueryChecksService } from '../../../services/query-checks.service';
import { listSearchWithCurrent$, warm$ } from '../helpers/suggestions';
import { FieldErrorComponent } from './field-error.component';
import { FieldErrorsDirective } from './field-errors.directive';
import { SignInState } from '../../../../../tabs/sign-in-state';
import { FormErrors } from './form-errors';
import { AttributeModel } from 'src/app/models/incoming/attrubute/attribute-model';

/** What the list shows for one group: its columns that match, and the line that says why it has none. */
interface GroupView {
  group: ColumnGroup;
  columns: AttributeModel[];
  note: string;
  /** The columns of this group are on the way: the note shows a spinner. */
  loading: boolean;
}

interface ColumnListView {
  groups: GroupView[];
  /** What the list says when it has no column at all. */
  empty: 'no-environment' | 'sign-in' | 'loading' | 'load-failed' | 'no-match' | 'none-to-offer';
  withoutAlias: string[];
  filter: ListFilterView;
}

/**
 * The Column field of a condition that compares its column with another one (`valueof`). The list offers the columns
 * of the same type: those of the table of the condition, then `alias.column` of every link-entity that has an alias.
 */
@Component({
  selector: 'app-valueof-field',
  imports: [AsyncPipe, ReactiveFormsModule, NgIcon, HlmAutocompleteImports, HlmInputGroupImports, HlmSpinner, FloatFieldComponent, AutocompleteFieldDirective,
    FieldErrorComponent, FieldErrorsDirective, ListFilterEmptyPipe, ListFilterFooterComponent],
  styles: [':host { display: block; }'],
  template: `
    @let view = view$ | async;
    <div class="flex flex-col gap-1.5">
      <app-float-field label="Column" [sub]="attributeType()" for="condition-valueof" [appFieldErrors]="errors().field('valueof')">
        <hlm-autocomplete-search appAutocompleteField [formControl]="control">
          <hlm-autocomplete-input inputId="condition-valueof" placeholder="" [showSearch]="false" (change)="commit()" (keydown.enter)="commit()">
            @if (view?.empty === 'loading') {
              <hlm-input-group-addon align="inline-end"><hlm-spinner /></hlm-input-group-addon>
            } @else if (control.value) {
              <hlm-input-group-addon align="inline-end">
                <button hlmInputGroupButton size="icon-xs" aria-label="Clear column" (click)="clear()">
                  <ng-icon name="lucideX" />
                </button>
              </hlm-input-group-addon>
            }
          </hlm-autocomplete-input>
          <hlm-autocomplete-content *hlmAutocompletePortal data-shows-empty>
            <div hlmAutocompleteList>
              <hlm-autocomplete-empty class="px-3" data-testid="valueof-empty">
                @switch ((view?.filter | listFilterEmpty: 'column') ? 'filtered' : view?.empty) {
                  @case ('filtered') { {{ view?.filter | listFilterEmpty: 'column' }} }
                  @case ('no-environment') { Connect to an environment to load the columns. }
                  @case ('sign-in') { Sign in to load the columns. }
                  @case ('loading') {
                    <span class="flex items-center justify-center gap-2"><hlm-spinner /> Loading the columns…</span>
                  }
                  @case ('load-failed') { Could not load the columns. Use Reload metadata in the menu of the tab to try again. }
                  @case ('none-to-offer') { There is no other {{ attributeType() }} column to compare with. Type alias.column for a column of a linked table. }
                  @default { No {{ attributeType() }} column matches "{{ control.value }}". Type alias.column for a column of a linked table. }
                }
              </hlm-autocomplete-empty>
              @for (entry of view?.groups; track entry.group.prefix + entry.group.table; let first = $first) {
                @if (!first) {
                  <div hlmAutocompleteSeparator></div>
                }
                <!-- A group without a column would be hidden by the list, with its note -->
                @if (entry.columns.length) {
                  <div hlmAutocompleteGroup>
                    <div hlmAutocompleteLabel>{{ entry.group.heading }}</div>
                    @for (column of entry.columns; track column.logicalName) {
                      <hlm-autocomplete-item [value]="entry.group.prefix + column.logicalName">
                        <div class="option-content">
                          <span class="logical-name">@if (entry.group.prefix) {<span class="text-muted-foreground">{{ entry.group.prefix }}</span>}{{ column.logicalName }}</span>
                          <span class="display-name">{{ column.displayName }}</span>
                        </div>
                      </hlm-autocomplete-item>
                    }
                  </div>
                } @else {
                  <div>
                    <div hlmAutocompleteLabel>{{ entry.group.heading }}</div>
                    <div class="text-muted-foreground flex items-center gap-2 px-2 py-1.5 text-sm" data-testid="valueof-group-note">
                      @if (entry.loading) { <hlm-spinner class="size-3.5" /> }
                      {{ entry.note }}
                    </div>
                  </div>
                }
              }
              @for (table of view?.withoutAlias; track $index; let first = $first) {
                @if (first) {
                  <div hlmAutocompleteSeparator></div>
                }
                <div class="text-muted-foreground px-2 py-1.5 text-xs" data-testid="valueof-no-alias">
                  {{ table }} has no alias. Give the link-entity an alias to compare with its columns.
                </div>
              }
            </div>
            <app-list-filter-footer [view]="view?.filter" />
          </hlm-autocomplete-content>
        </hlm-autocomplete-search>
      </app-float-field>
      <app-field-error [field]="errors().field('valueof')" />
    </div>`,
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class ValueOfFieldComponent implements OnInit {
  private readonly attributeService = inject(AttributeEntityService);
  private readonly listFilter = inject(ListFilterService);
  private readonly signInState = inject(SignInState);
  private readonly store = inject(QueryStore);
  private readonly checks = inject(QueryChecksService);
  private readonly unparsedEdits = inject(UnparsedEditsService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly cdr = inject(ChangeDetectorRef);

  readonly nodeId = input.required<string>();
  /** The errors of the form. Its layout holds `valueof`. */
  readonly errors = input.required<FormErrors>();
  /** The column of the condition: the list offers the columns of its type. */
  readonly attributeValue = input.required<string>();
  readonly attributeType = input.required<string>();
  /** The operator does not take a column: the clear button leaves the mode instead of clearing the text. */
  readonly removable = input(false);
  /** The user left the Column mode with the clear button. */
  readonly removed = output<void>();

  readonly control = new FormControl('');
  view$: Observable<ColumnListView>;
  private choices: ColumnChoices;
  private node: NodeBinding;

  ngOnInit(): void {
    this.node = new NodeBinding(this.store, this.nodeId(), this.destroyRef);
    this.unparsedEdits.guardControls(this.control);
    this.node.follow(this.control, AttributeNames.conditionValueOf, { changeDetector: this.cdr });
    // Typed text waits for change or Enter, as the Attribute field does: half a name is not a column to check
    this.control.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(value => {
      if (!value || this.isListed(value)) {
        this.commit();
      }
    });

    const choices$ = columnChoices$(
      this.checks, this.store.tree$, this.nodeId(), this.attributeValue(), this.attributeType(),
      entityName => this.attributeService.getAttributes(entityName),
      this.attributeService.changes$
    );

    // Each group is filtered by the columns of its own table
    const filtered$ = choices$.pipe(switchMap(choices => combineLatest(
      choices.groups.map(group => this.listFilter.columns$(group.state.status === 'ready' ? group.table : null))
    ).pipe(map(filters => ({ choices, filters })))));

    this.view$ = warm$(combineLatest([filtered$, listSearchWithCurrent$(this.control), this.signInState.needed$]).pipe(
      map(([{ choices, filters }, search, signInNeeded]) => {
        this.choices = choices;
        return this.viewOf(choices, filters, search, signInNeeded);
      }),
      shareReplay({ bufferSize: 1, refCount: true })
    ), this.destroyRef);
  }

  commit(): void {
    this.node.dispatch(setAttribute(this.nodeId(), AttributeNames.conditionValueOf, this.control.value ?? ''));
  }

  clear(): void {
    if (this.removable()) {
      this.removed.emit();
    } else {
      clearAndFocus(this.control, 'condition-valueof');
    }
  }

  private isListed(value: string): boolean {
    return !!this.choices?.groups.some(group => group.columns.some(column => group.prefix + column.logicalName === value));
  }

  private viewOf(
    choices: ColumnChoices, filters: ListFilterState[], search: { text: string; typing: boolean; current: string }, signInNeeded: boolean
  ): ColumnListView {
    const current = search.current.trim().toLowerCase();
    let hidden = 0;
    const groups: GroupView[] = choices.groups.map((all, index): GroupView => {
      const left = filteredGroup(all, filters[index].hidden, current, search);
      hidden += left.hidden;
      const columns = visibleColumns(left.group, search);
      return {
        group: all, columns, loading: index > 0 && all.state.status === 'loading' && !signInNeeded,
        note: this.noteOf(all, columns, index === 0, !search.typing || !search.text.trim(), left.hidden ? filters[index].name : '', signInNeeded)
      };
    }).filter(entry => entry.columns.length > 0 || entry.note);

    const own = choices.groups[0];
    const empty = !this.attributeService.hasActiveEnvironment ? 'no-environment'
      : own.state.status === 'loading' ? (signInNeeded ? 'sign-in' : 'loading')
      : own.state.status === 'failed' ? 'load-failed'
      : !search.text.trim() ? 'none-to-offer'
      : 'no-match';
    // The groups can differ: one may still load its filter when another has it
    const { status, name, shortName } = filters.find(filter => filter.status !== 'on') ?? filters[0];
    const filter = {
      status, name, shortName, hidden, search: search.typing ? search.text : '', empty: !groups.some(entry => entry.columns.length)
    };
    return { groups, empty, withoutAlias: choices.withoutAlias, filter };
  }

  // The group of the table of the condition tells about a load that is not done only through the empty list
  private noteOf(
    group: ColumnGroup, shown: AttributeModel[], own: boolean, notTyped: boolean, hiddenBy: string, signInNeeded: boolean
  ): string {
    switch (group.state.status) {
      case 'loading':
        if (own) return '';
        return signInNeeded ? `Sign in to load the columns of ${group.table}.` : `Loading the columns of ${group.table}…`;
      case 'failed': return own ? '' : `Could not load the columns of ${group.table}.`;
      case 'ready': {
        if (!notTyped || shown.length) return '';
        return hiddenBy ? `${hiddenBy} hides the ${this.attributeType()} columns of ${group.table}.`
          : `${group.table} has no other ${this.attributeType()} columns.`;
      }
      default: return '';
    }
  }
}
