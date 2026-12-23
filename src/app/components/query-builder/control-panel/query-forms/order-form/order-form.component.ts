import { FloatFieldComponent } from '../../../../shared/float-field/float-field.component';
import { isFetchXmlTrue } from 'src/app/components/query-builder/models/fetch-xml-boolean';
import { Component, OnInit, ChangeDetectionStrategy, ChangeDetectorRef, DestroyRef, inject, input } from '@angular/core';
import { FormControl, FormsModule, ReactiveFormsModule    } from '@angular/forms';
import { BehaviorSubject, Observable, merge } from 'rxjs';
import { distinctUntilChanged, map, startWith } from 'rxjs/operators';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AttributeModel } from 'src/app/models/incoming/attrubute/attribute-model';
import { AttributeEntityService } from '../../../services/entity-services/attribute-entity.service';
import { NodeTreeService } from '../../../services/node-tree.service';
import { AttributeNames } from '../../../models/constants/attribute-names';
import { AttributeType } from '../../../models/constants/dataverse/attribute-types';
import { isAggregateQuery$ } from '../helpers/node-values';
import { AggregateAlias, orderAliasChoices } from '../../../services/aggregate-aliases';
import { DATE_GROUPING_CHOICES, FUNCTION_CHOICES, GROUP_BY } from '../helpers/aggregate-role';
import { QueryNode } from '../../../models/query-node';
import { AttributeData } from '../../../models/constants/attribute-data';
import { CommonModule } from '@angular/common';
import { FormShellComponent } from '../shared/form-shell.component';
import { bindControlToAttribute } from '../helpers/attribute-binding';
import { columnOwnerMetadata$ } from '../helpers/entity-metadata';
import { hiddenSuggestions$ } from '../helpers/hidden-suggestions';
import { QueryStore } from '../../../store/query-store';
import { DuplicateAttributesService } from 'src/app/services/duplicate-attributes.service';
import { QueryChecksService } from '../../../services/query-checks.service';
import { orderSortHint$ } from '../helpers/order-sort-hint';
import { suggestions$, warm$ } from '../helpers/suggestions';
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
  private nodeTreeService = inject(NodeTreeService);
  private destroyRef = inject(DestroyRef);
  private cdr = inject(ChangeDetectorRef);
  private formErrors = inject(FormErrorsFactory);
  private checks = inject(QueryChecksService);
  private store = inject(QueryStore);
  private duplicateAttributes = inject(DuplicateAttributesService);
  private unparsedEdits = inject(UnparsedEditsService);

  errors: FormErrors;
  readonly clearAndFocus = clearAndFocus;

  readonly isLoadingAttributes$ = new BehaviorSubject<boolean>(false);
  filteredAttributes$: Observable<AttributeModel[]>;
  sortHint$: Observable<string | null>;

  attributeFormControl = new FormControl('');
  aliasFormControl = new FormControl('');
  descendingFormControl = new FormControl(false);

  /** An aggregate query sorts by an alias, an ordinary one by a column. */
  isAggregate$: Observable<boolean>;
  /** The aliases this order can sort by; null while it is not known which entity they belong to. */
  aliasChoices$: Observable<AliasChoice[] | null>;

  readonly selectedNode = input.required<QueryNode>();

  ngOnInit() {
    this.errors = this.formErrors.create(this.selectedNode().id, {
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
    const selectedNode = this.selectedNode();
    this.unparsedEdits.guardControls(this.attributeFormControl, this.aliasFormControl, this.descendingFormControl);

    bindControlToAttribute(this.attributeFormControl, selectedNode, AttributeData.Order.Attribute, this.destroyRef, { changeDetector: this.cdr });
    bindControlToAttribute(this.aliasFormControl, selectedNode, AttributeData.Order.Alias, this.destroyRef, { changeDetector: this.cdr });

    // Dataverse takes a column or an alias, never both: the one the user picks replaces the other
    this.attributeFormControl.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(column => {
      if (column) {
        selectedNode.removeAttribute(AttributeNames.orderAlias);
      }
    });
    this.aliasFormControl.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(alias => {
      if (alias) {
        selectedNode.removeAttribute(AttributeNames.orderAttribute);
      }
    });

    bindControlToAttribute<boolean>(this.descendingFormControl, selectedNode, AttributeData.Order.Desc, this.destroyRef, {
      fromModel: value => isFetchXmlTrue(value),
      toModel: value => value.toString()
    });
  }

  private setupAttributeAutocomplete() {
    const attributes$ = columnOwnerMetadata$<AttributeModel[]>(this.checks, this.selectedNode(), {
      load: (entityName, loading) => this.attributeService.getAttributes(entityName, loading),
      empty: [],
      loading$: this.isLoadingAttributes$,
      retryOn$: this.attributeService.changes$
    });

    this.sortHint$ = orderSortHint$(this.selectedNode(), attributes$);
    // Dataverse cannot sort by a multi-select choice column (see OrderNodeColumnTypeValidatorService)
    const sortable$ = attributes$.pipe(map(columns => columns.filter(column => column.attributeType !== AttributeType.MULTI_SELECT_PICKLIST)));
    this.filteredAttributes$ = warm$(suggestions$(this.attributeFormControl, sortable$, hiddenSuggestions$(this.store, this.duplicateAttributes, this.selectedNode().id)), this.destroyRef);
  }

  private setupAliasChoices() {
    const node = this.selectedNode();
    this.isAggregate$ = isAggregateQuery$(node);

    // The aliases belong to other nodes: only the tree reports that one is added, removed or edited
    this.aliasChoices$ = merge(this.nodeTreeService.treeChanged$, node.attributes$).pipe(
      startWith(null),
      map(() => orderAliasChoices(node)?.map(toAliasChoice) ?? null),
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
