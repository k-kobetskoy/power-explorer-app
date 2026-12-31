import { FloatFieldComponent } from '../../../../shared/float-field/float-field.component';
import { ChangeDetectorRef, Component, DestroyRef, OnInit, ChangeDetectionStrategy, ViewChild, inject, input } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { BrnAutocompleteSearch } from '@spartan-ng/brain/autocomplete';
import { FormBuilder, FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { Observable, BehaviorSubject, combineLatest, debounceTime, map } from 'rxjs';
import { AttributeModel } from 'src/app/models/incoming/attrubute/attribute-model';
import { AttributeEntityService, EntityColumns } from 'src/app/components/query-builder/services/entity-services/attribute-entity.service';
import { AttributeType } from '../../../models/constants/dataverse/attribute-types';
import { FilterOperatorTypes } from '../../../models/constants/ui/option-set-types';
import { AttributeData } from '../../../models/constants/attribute-data';
import { AttributeNames } from '../../../models/constants/attribute-names';
import { setConditionColumn } from '../../../core/condition-commands';
import { setAttribute } from '../../../core/field-commands';
import { QueryStore } from '../../../store/query-store';
import { NodeBinding } from '../helpers/node-binding';
import { CommonModule } from '@angular/common';
import { FormShellComponent } from '../shared/form-shell.component';
import { ScalarValueFormComponent } from './scalar-value-form/scalar-value-form.component';
import { OptionValueFormComponent } from './option-value-form/option-value-form.component';
import { StringFormComponent } from './string-form/string-form.component';
import { FormsModule } from '@angular/forms';
import { columnOwnerMetadata$ } from '../helpers/entity-metadata';
import { columnsSignInText$ } from '../helpers/empty-list-reason';
import { SignInState } from 'src/app/tabs/sign-in-state';
import { QueryChecksService } from '../../../services/query-checks.service';
import { filteredSuggestions$, warm$ } from '../helpers/suggestions';
import { ListFilterEmptyPipe } from '../../../list-filter/list-filter-empty.pipe';
import { ListFilterFooterComponent } from '../../../list-filter/list-filter-footer.component';
import { TABLE_NAME, columnsFilter$ } from '../../../list-filter/list-filter-lists';
import { ListFilterView } from '../../../models/list-filter';
import { ListFilterService } from '../../../services/list-filter.service';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { NgIcon } from '@ng-icons/core';
import { HlmAutocompleteImports } from '@spartan-ng/helm/autocomplete';
import { HlmInputGroupImports } from '@spartan-ng/helm/input-group';
import { HlmSpinner } from '@spartan-ng/helm/spinner';
import { AutocompleteFieldDirective } from '../helpers/autocomplete-field.directive';
import { focusKeepingListClosed, returnFocusAfterQuestion } from '../helpers/clear-field';
import { FieldErrorComponent } from '../shared/field-error.component';
import { FieldErrorsDirective } from '../shared/field-errors.directive';
import { FormErrors, FormErrorsFactory } from '../shared/form-errors';
import { UnplacedErrorsComponent } from '../shared/unplaced-errors.component';
import { VALUES_FIELD } from '../../../models/node-errors';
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
        NgIcon,
        HlmSpinner,
        HlmInputGroupImports,
        HlmAutocompleteImports,
        HlmButtonImports,
        CommonModule,
        ReactiveFormsModule,
        FormShellComponent,
        ScalarValueFormComponent,
        OptionValueFormComponent,
        StringFormComponent,
        FormsModule
    ],
    selector: 'app-filter-condition-form',
    templateUrl: './filter-condition-form.component.html',
    styleUrls: ['./filter-condition-form.component.css'],
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class FilterConditionFormComponent implements OnInit {
  private attributeEntityService = inject(AttributeEntityService);
  private store = inject(QueryStore);
  private destroyRef = inject(DestroyRef);
  private cdr = inject(ChangeDetectorRef);
  private formErrors = inject(FormErrorsFactory);
  private checks = inject(QueryChecksService);
  private readonly listFilter = inject(ListFilterService);
  private readonly signInState = inject(SignInState);
  private unparsedEdits = inject(UnparsedEditsService);
  /** The value of a pick that waits for the answer: the list is closed by the question, so the pick cannot be seen later. */
  private pickedAtQuestion: unknown = null;

  errors: FormErrors;

  @ViewChild('attributeAutocomplete', { read: BrnAutocompleteSearch }) attributeAutocomplete?: BrnAutocompleteSearch<string>;

  private readonly conditionAttribute = AttributeData.Condition.Attribute;
  private readonly conditionOperator = AttributeData.Condition.Operator;
  private readonly conditionValue = AttributeData.Condition.Value;

  /** The id of the condition. */
  readonly nodeId = input.required<string>();
  private node: NodeBinding;
  // The attribute the operator and the value of the node belong to
  private committedAttribute = '';
  private knownAttributes: AttributeModel[] = [];

  readonly isLoadingAttributes$ = new BehaviorSubject<boolean>(false);

  private columns$: Observable<EntityColumns>;
  /** The columns the Attribute list offers. */
  attributes$: Observable<AttributeModel[]>;
  filteredAttributes$: Observable<AttributeModel[]>;
  attributeFilter$: Observable<ListFilterView>;
  attributesSignInText$: Observable<string>;
  selectedAttribute$: BehaviorSubject<AttributeModel | null> = new BehaviorSubject<AttributeModel | null>(null);
  FilterOperatorTypes = FilterOperatorTypes;

  attributeFormControl = new FormControl('');

  ngOnInit() {
    this.node = new NodeBinding(this.store, this.nodeId(), this.destroyRef);
    this.setupErrors();

    this.committedAttribute = this.node.value(AttributeNames.conditionAttribute) ?? '';

    this.setupAttributesSubscription();

    this.setupSelectedAttribute();

    this.unparsedEdits.guardControl(this.attributeFormControl, value => this.pickedAtQuestion = this.isPicked(value as string) ? value : null);

    this.node.follow(this.attributeFormControl, AttributeNames.conditionAttribute, { changeDetector: this.cdr });

    // Not (valueChange) of the autocomplete: a pick of the text that is already typed does not emit it
    this.attributeFormControl.valueChanges.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(value => this.writeAttribute(value));

    const table$ = columnOwnerMetadata$(this.checks, this.store.tree$, this.nodeId(), TABLE_NAME);
    const list$ = warm$(filteredSuggestions$(this.attributeFormControl, this.attributes$, columnsFilter$(this.listFilter, table$))
      .pipe(debounceTime(50)), this.destroyRef);
    this.filteredAttributes$ = list$.pipe(map(list => list.items));
    this.attributeFilter$ = list$.pipe(map(list => list.filter));
    this.attributesSignInText$ = columnsSignInText$(this.signInState.needed$, this.attributes$);
  }

  private setupErrors() {
    const operator = this.conditionOperator.EditorName;
    const value = this.conditionValue.EditorName;
    const valueOf = AttributeData.Condition.ValueOf.EditorName;
    this.errors = this.formErrors.create(this.nodeId(), {
      [AttributeData.Condition.Entity.EditorName]: 'immediately',
      [this.conditionAttribute.EditorName]: 'afterLeave',
      [operator]: 'immediately',
      [value]: 'afterLeave',
      [valueOf]: 'afterLeave',
      [VALUES_FIELD]: { timing: 'afterLeave', enter: false, hideWhileTyping: false }
    }, this.destroyRef);

    // The operator and the value have no inputs until the column is known
    const dependent = [operator, value, VALUES_FIELD];
    this.selectedAttribute$.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(attribute => {
        this.errors.setPlaced(dependent, !!attribute);
        if (!attribute) {
          this.errors.setPlaced([valueOf], false);
        }
      });

    // The value forms place it while they show the Column field
    this.errors.setPlaced([valueOf], false);

    // While the column shows an error or its list is loading, what depends on it would say nothing new
    this.errors.holdWhile([...dependent, valueOf], combineLatest([this.errors.field(this.conditionAttribute.EditorName).message$, this.isLoadingAttributes$]).pipe(
      map(([message, loading]) => !!message || loading)
    ));
  }

  setupAttributesSubscription() {
    this.columns$ = columnOwnerMetadata$<EntityColumns>(this.checks, this.store.tree$, this.nodeId(), {
      load: (entityName, loading) => this.attributeEntityService.getColumns(entityName, loading),
      empty: { offered: [], readable: [] },
      loading$: this.isLoadingAttributes$,
      retryOn$: this.attributeEntityService.changes$
    }).pipe(takeUntilDestroyed(this.destroyRef));
    this.attributes$ = this.columns$.pipe(map(columns => columns.offered));
  }

  // Shows the operator and value inputs for the attribute the node already has, and hides them while the list does not know it.
  // Does not write to the model. An empty list is no answer: the columns are loading, or there is no metadata.
  // A column the list of suggestions does not offer is known too
  private setupSelectedAttribute() {
    this.columns$.subscribe(({ readable }) => {
      this.knownAttributes = readable;

      if (readable.length > 0) {
        this.selectedAttribute$.next(this.findAttributeModel(this.committedAttribute) ?? null);
      }
    });
  }

  /** The clear button of the Column field: the column goes, and the operator and the value with it. */
  clearAttribute() {
    const inputId = 'condition-attribute';
    returnFocusAfterQuestion(inputId, () => this.unparsedEdits.run(() => {
      if (this.committedAttribute) {
        this.commitClearedAttribute();
      } else {
        this.node.dispatch(setAttribute(this.nodeId(), AttributeNames.conditionAttribute, ''));
      }
    }));

    if (!this.unparsedEdits.asking) {
      focusKeepingListClosed(document.getElementById(inputId));
    }
  }

  // The control reports every change of the text. A value taken from the list is committed here, in one command;
  // a typed name is only written, and Enter or the change event of the input commits it
  private writeAttribute(value: string | null) {
    const pickedBeforeQuestion = this.pickedAtQuestion === value;
    this.pickedAtQuestion = null;

    if (value && (pickedBeforeQuestion || this.isPicked(value))) {
      this.commitAttribute(value);
    } else {
      this.node.dispatch(setAttribute(this.nodeId(), AttributeNames.conditionAttribute, value ?? ''));
    }
  }

  private isPicked(value: string): boolean {
    return !!value && this.attributeAutocomplete?.keyManager.activeItem?.value() === value;
  }

  // The user has chosen an attribute: an option of the list, or a typed name confirmed by Enter or by leaving the input
  commitAttribute(value: string) {
    if (!value) {
      this.commitClearedAttribute();
      return;
    }

    const attribute = this.findAttributeModel(value);
    if (!attribute) {
      this.commitUncheckedAttribute(value);
      return;
    }

    // The operator and the value of an unknown name are kept: the name may have been a typo
    const reset = !this.isCommittedAttribute(attribute.logicalName) && !this.committedAttributeIsUnknown();
    this.node.dispatch(setConditionColumn(this.nodeId(), attribute.logicalName, { reset }));

    this.committedAttribute = attribute.logicalName;
    this.selectedAttribute$.next(attribute);
  }

  // An empty name that the node already had (no attribute, from the XML) is not a user's change, so nothing is reset
  private commitClearedAttribute() {
    if (!this.committedAttribute) {
      return;
    }

    // Not `clearConditionColumn`: the keyboard may have emptied the column of the node already
    this.node.dispatch(setConditionColumn(this.nodeId(), '', { reset: true }));
    this.committedAttribute = '';
    this.selectedAttribute$.next(null);
  }

  // With a list, the inputs go and the operator and the value stay, to come back when the name is a column again.
  // While the columns are loading a name cannot be checked, but the node already holds it: the operator
  // and the value of the previous attribute must go now, the user may leave the node before the list arrives
  private commitUncheckedAttribute(value: string) {
    const committed = this.isCommittedAttribute(value);
    this.node.dispatch(setConditionColumn(this.nodeId(), value, { reset: !committed && this.knownAttributes.length === 0 }));
    if (committed) {
      return;
    }

    this.committedAttribute = value;
    // Hides the inputs of the previous attribute; with a loading list, those of the new one appear with it
    this.selectedAttribute$.next(null);
  }

  private isCommittedAttribute(logicalName: string): boolean {
    return logicalName.toLowerCase() === this.committedAttribute.toLowerCase();
  }

  private committedAttributeIsUnknown(): boolean {
    return !!this.committedAttribute && this.knownAttributes.length > 0 && !this.findAttributeModel(this.committedAttribute);
  }

  private findAttributeModel(logicalName: string): AttributeModel | undefined {
    const name = (logicalName ?? '').toLowerCase();
    return this.knownAttributes.find(attr => attr.logicalName.toLowerCase() === name);
  }

  getFilterOperatorType(attribute: AttributeModel) {
    switch (attribute.attributeType) {
      case AttributeType.INTEGER:
      case AttributeType.DECIMAL:
      case AttributeType.BIG_INT:
      case AttributeType.MONEY:
      case AttributeType.DOUBLE:
        return FilterOperatorTypes.NUMBER;
      case AttributeType.DATE_TIME:
        return FilterOperatorTypes.DATE_TIME;
      case AttributeType.BOOLEAN:
        return FilterOperatorTypes.BOOLEAN;
      case AttributeType.UNIQUE_IDENTIFIER:
      case AttributeType.LOOKUP:
      case AttributeType.OWNER:
      case AttributeType.CUSTOMER:
        return FilterOperatorTypes.ID;
      case AttributeType.PICKLIST:
      case AttributeType.MULTI_SELECT_PICKLIST:
        return FilterOperatorTypes.PICKLIST;
      case AttributeType.STATE:
      case AttributeType.STATUS:
        return FilterOperatorTypes.STATUS;
      default:
        return FilterOperatorTypes.STRING;
    }
  }
}
