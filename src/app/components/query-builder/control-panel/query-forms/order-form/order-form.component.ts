import { FloatFieldComponent } from '../../../../shared/float-field/float-field.component';
import { isFetchXmlTrue } from 'src/app/components/query-builder/models/fetch-xml-boolean';
import { Component, OnInit, ChangeDetectionStrategy, ChangeDetectorRef, DestroyRef, inject, input } from '@angular/core';
import { FormControl, FormsModule, ReactiveFormsModule    } from '@angular/forms';
import { BehaviorSubject, Observable } from 'rxjs';
import { distinctUntilChanged, map } from 'rxjs/operators';
import { AttributeModel } from 'src/app/models/incoming/attrubute/attribute-model';
import { AttributeEntityService } from '../../../services/entity-services/attribute-entity.service';
import { AttributeNames } from '../../../models/constants/attribute-names';
import { AttributeType } from '../../../models/constants/dataverse/attribute-types';
import { AggregateAlias, orderAliasChoices } from '../../../services/aggregate-aliases';
import { DATE_GROUPING_CHOICES, FUNCTION_CHOICES, GROUP_BY } from '../helpers/aggregate-role';
import { AttributeData } from '../../../models/constants/attribute-data';
import { CommonModule } from '@angular/common';
import { FormShellComponent } from '../shared/form-shell.component';
import { setAttribute, setOrderAlias, setOrderColumn } from '../../../core/field-commands';
import { attributeValue } from '../../../core/model-node';
import { NodeBinding } from '../helpers/node-binding';
import { columnOwnerMetadata$ } from '../helpers/entity-metadata';
import { columnsSignInText$ } from '../helpers/empty-list-reason';
import { SignInState } from 'src/app/tabs/sign-in-state';
import { hiddenSuggestions$ } from '../helpers/hidden-suggestions';
import { QueryStore } from '../../../store/query-store';
import { DuplicateAttributesService } from 'src/app/services/duplicate-attributes.service';
import { QueryChecksService } from '../../../services/query-checks.service';
import { orderSortHint$ } from '../helpers/order-sort-hint';
import { filteredSuggestions$, warm$ } from '../helpers/suggestions';
import { ListFilterEmptyPipe } from '../../../list-filter/list-filter-empty.pipe';
import { ListFilterFooterComponent } from '../../../list-filter/list-filter-footer.component';
import { TABLE_NAME, columnsFilter$ } from '../../../list-filter/list-filter-lists';
import { ListFilterView } from '../../../models/list-filter';
import { ListFilterService } from '../../../services/list-filter.service';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { HlmSelectImports } from '@spartan-ng/helm/select';
import { NgIcon } from '@ng-icons/core';
import { HlmAutocompleteImports } from '@spartan-ng/helm/autocomplete';
import { HlmInputGroupImports } from '@spartan-ng/helm/input-group';
import { HlmLabel } from '@spartan-ng/helm/label';
import { HlmSpinner } from '@spartan-ng/helm/spinner';
import { HlmCheckbox } from '@spartan-ng/helm/checkbox';
import { AutocompleteFieldDirective } from '../helpers/autocomplete-field.directive';
import { clearAndFocus } from '../helpers/clear-field';
import { FieldErrorComponent } from '../shared/field-error.component';
import { FieldErrorsDirective } from '../shared/field-errors.directive';
import { FormErrors, FormErrorsFactory } from '../shared/form-errors';
import { UnplacedErrorsComponent } from '../shared/unplaced-errors.component';
import { UnparsedEditsService } from '../../../services/unparsed-edits.service';
import { EntityFieldComponent } from '../shared/entity-field.component';
import { EntityHintComponent } from '../shared/entity-hint.component';

@Component({
    imports: [
        FloatFieldComponent,
        AutocompleteFieldDirective,
        FieldErrorComponent,
        FieldErrorsDirective,
        ListFilterEmptyPipe,
        ListFilterFooterComponent,
        EntityFieldComponent,
        EntityHintComponent,
        UnplacedErrorsComponent,
        HlmLabel,
        HlmCheckbox,
        NgIcon,
        HlmSpinner,
        HlmInputGroupImports,
        HlmAutocompleteImports,
        HlmButtonImports,
        HlmSelectImports,
        CommonModule,
        ReactiveFormsModule,
        FormShellComponent,
        FormsModule
    ],
    selector: 'app-order-form',
    templateUrl: './order-form.component.html',
    styleUrls: ['./order-form.component.css'],
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class OrderFormComponent implements OnInit {
  private attributeService = inject(AttributeEntityService);
  private destroyRef = inject(DestroyRef);
  private cdr = inject(ChangeDetectorRef);
  private formErrors = inject(FormErrorsFactory);
  private checks = inject(QueryChecksService);
  private readonly listFilter = inject(ListFilterService);
  private readonly signInState = inject(SignInState);
  private store = inject(QueryStore);
  private duplicateAttributes = inject(DuplicateAttributesService);
  private unparsedEdits = inject(UnparsedEditsService);

  errors: FormErrors;
  readonly clearAndFocus = clearAndFocus;

  readonly isLoadingAttributes$ = new BehaviorSubject<boolean>(false);
  filteredAttributes$: Observable<AttributeModel[]>;
  attributeFilter$: Observable<ListFilterView>;
  attributesSignInText$: Observable<string>;
  sortHint$: Observable<string | null>;

  attributeFormControl = new FormControl('');
  aliasFormControl = new FormControl('');
  descendingFormControl = new FormControl(false);

  /** An aggregate query sorts by an alias, an ordinary one by a column. */
  isAggregate$: Observable<boolean>;
  /** The aliases this order can sort by; null while it is not known which entity they belong to. */
  aliasChoices$: Observable<AliasChoice[] | null>;

  /** The id of the order. */
  readonly nodeId = input.required<string>();

  ngOnInit() {
    this.errors = this.formErrors.create(this.nodeId(), {
      [AttributeData.Order.Entity.EditorName]: 'immediately',
      [AttributeData.Order.Attribute.EditorName]: 'immediately',
      [AttributeData.Order.Alias.EditorName]: 'immediately',
      [AttributeData.Order.Desc.EditorName]: 'immediately'
    }, this.destroyRef);

    this.setupBindings();

    this.setupAttributeAutocomplete();

    this.setupAliasChoices();
  }

  private setupBindings() {
    const id = this.nodeId();
    const node = new NodeBinding(this.store, id, this.destroyRef);
    this.unparsedEdits.guardControls(this.attributeFormControl, this.aliasFormControl, this.descendingFormControl);

    // Dataverse takes a column or an alias, never both: the commands drop the other one
    node.bind(this.attributeFormControl, AttributeNames.orderAttribute, {
      command: column => setOrderColumn(id, column ?? ''),
      changeDetector: this.cdr
    });
    node.bind(this.aliasFormControl, AttributeNames.orderAlias, {
      command: alias => setOrderAlias(id, alias ?? ''),
      changeDetector: this.cdr
    });
    node.bind<boolean>(this.descendingFormControl, AttributeNames.orderDescending, {
      fromModel: value => isFetchXmlTrue(value),
      command: value => setAttribute(id, AttributeNames.orderDescending, String(value))
    });
  }

  private setupAttributeAutocomplete() {
    const attributes$ = columnOwnerMetadata$<AttributeModel[]>(this.checks, this.store.tree$, this.nodeId(), {
      load: (entityName, loading) => this.attributeService.getAttributes(entityName, loading),
      empty: [],
      loading$: this.isLoadingAttributes$,
      retryOn$: this.attributeService.changes$
    });

    this.sortHint$ = orderSortHint$(this.store.tree$, this.nodeId(), attributes$);
    // Dataverse cannot sort by a multi-select choice column (see OrderNodeColumnTypeValidatorService)
    const sortable$ = attributes$.pipe(map(columns => columns.filter(column => column.attributeType !== AttributeType.MULTI_SELECT_PICKLIST)));
    const table$ = columnOwnerMetadata$(this.checks, this.store.tree$, this.nodeId(), TABLE_NAME);
    const list$ = warm$(filteredSuggestions$(this.attributeFormControl, sortable$, columnsFilter$(this.listFilter, table$),
      hiddenSuggestions$(this.store, this.duplicateAttributes, this.nodeId())), this.destroyRef);
    this.filteredAttributes$ = list$.pipe(map(list => list.items));
    this.attributeFilter$ = list$.pipe(map(list => list.filter));
    this.attributesSignInText$ = columnsSignInText$(this.signInState.needed$, attributes$);
  }

  private setupAliasChoices() {
    this.isAggregate$ = this.store.tree$.pipe(
      map(tree => isFetchXmlTrue(attributeValue(tree, AttributeNames.rootAggregate))),
      distinctUntilChanged()
    );

    // The aliases belong to other nodes, so the whole tree is read
    this.aliasChoices$ = this.store.tree$.pipe(
      map(tree => orderAliasChoices(tree, this.nodeId())?.map(toAliasChoice) ?? null),
      distinctUntilChanged((a, b) => JSON.stringify(a) === JSON.stringify(b))
    );
  }
}

export interface AliasChoice {
  alias: string;
  description: string;
}

const lowerLabel = (value: string): string => DATE_GROUPING_CHOICES.find(choice => choice.value === value)?.label.toLowerCase() ?? value;

/** `Sum · revenue`, `Group by · createdon by month`, `Count values · accountid, distinct`. */
function toAliasChoice(entry: AggregateAlias): AliasChoice {
  const column = entry.column || 'no column';
  if (entry.role === GROUP_BY) {
    return { alias: entry.alias, description: `Group by · ${column}${entry.dateGrouping ? ` by ${lowerLabel(entry.dateGrouping)}` : ''}` };
  }

  const label = FUNCTION_CHOICES.find(choice => choice.value === entry.role)?.label ?? entry.role;
  return { alias: entry.alias, description: `${label} · ${column}${entry.distinct ? ', distinct' : ''}` };
}
