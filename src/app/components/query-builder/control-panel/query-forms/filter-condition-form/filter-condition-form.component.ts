import { FloatFieldComponent } from '../../../../shared/float-field/float-field.component';
import { ChangeDetectorRef, Component, DestroyRef, OnInit, ChangeDetectionStrategy, ViewChild, inject, input } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { BrnAutocompleteSearch } from '@spartan-ng/brain/autocomplete';
import { FormBuilder, FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { Observable, BehaviorSubject, combineLatest, debounceTime, map } from 'rxjs';
import { AttributeModel } from 'src/app/models/incoming/attrubute/attribute-model';
import { AttributeEntityService } from 'src/app/components/query-builder/services/entity-services/attribute-entity.service';
import { AttributeType } from '../../../models/constants/dataverse/attribute-types';
import { FilterOperatorTypes } from '../../../models/constants/ui/option-set-types';
import { QueryNode } from '../../../models/query-node';
import { AttributeData } from '../../../models/constants/attribute-data';
import { CommonModule } from '@angular/common';
import { FormShellComponent } from '../shared/form-shell.component';
import { ScalarValueFormComponent } from './scalar-value-form/scalar-value-form.component';
import { OptionValueFormComponent } from './option-value-form/option-value-form.component';
import { StringFormComponent } from './string-form/string-form.component';
import { FormsModule } from '@angular/forms';
import { MultiValueNodesService } from '../../../services/multi-value-nodes.service';
import { FilterStaticData } from '../../../models/constants/ui/filter-static-data';
import { bindControlToAttribute } from '../helpers/attribute-binding';
import { columnOwnerMetadata$ } from '../helpers/entity-metadata';
import { QueryChecksService } from '../../../services/query-checks.service';
import { suggestions$, warm$ } from '../helpers/suggestions';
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
  private multiValueNodesService = inject(MultiValueNodesService);
  private destroyRef = inject(DestroyRef);
  private cdr = inject(ChangeDetectorRef);
  private formErrors = inject(FormErrorsFactory);
  private checks = inject(QueryChecksService);
  private unparsedEdits = inject(UnparsedEditsService);
  /** The value of a pick that waits for the answer: the list is closed by the question, so the pick cannot be seen later. */
  private pickedAtQuestion: unknown = null;

  errors: FormErrors;

  @ViewChild('attributeAutocomplete', { read: BrnAutocompleteSearch }) attributeAutocomplete?: BrnAutocompleteSearch<string>;

  private readonly conditionAttribute = AttributeData.Condition.Attribute;
  private readonly conditionOperator = AttributeData.Condition.Operator;
  private readonly conditionValue = AttributeData.Condition.Value;

  readonly selectedNode = input.required<QueryNode>();
  // The attribute the operator and the value of the node belong to
  private committedAttribute = '';
  private knownAttributes: AttributeModel[] = [];

  readonly isLoadingAttributes$ = new BehaviorSubject<boolean>(false);

  attributes$: Observable<AttributeModel[]>;
  filteredAttributes$: Observable<AttributeModel[]>;
  selectedAttribute$: BehaviorSubject<AttributeModel | null> = new BehaviorSubject<AttributeModel | null>(null);
  FilterOperatorTypes = FilterOperatorTypes;

  attributeFormControl = new FormControl('');

  ngOnInit() {
    this.setupErrors();

    this.committedAttribute = this.selectedNode().findAttribute(this.conditionAttribute.EditorName)?.value$.value ?? '';

    this.setupAttributesSubscription();

    this.setupSelectedAttribute();

    this.unparsedEdits.guardControl(this.attributeFormControl, value => this.pickedAtQuestion = this.isPicked(value as string) ? value : null);

    bindControlToAttribute(this.attributeFormControl, this.selectedNode(), this.conditionAttribute, this.destroyRef, { changeDetector: this.cdr });

    // Not (valueChange) of the autocomplete: a pick of the text that is already typed does not emit it
    this.attributeFormControl.valueChanges.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(value => this.commitPickedAttribute(value));

    this.filteredAttributes$ = warm$(suggestions$(this.attributeFormControl, this.attributes$).pipe(debounceTime(50)), this.destroyRef);
  }

  private setupErrors() {
    const operator = this.conditionOperator.EditorName;
    const value = this.conditionValue.EditorName;
    const valueOf = AttributeData.Condition.ValueOf.EditorName;
    this.errors = this.formErrors.create(this.selectedNode().id, {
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
    this.attributes$ = columnOwnerMetadata$<AttributeModel[]>(this.checks, this.selectedNode(), {
      load: (entityName, loading) => this.attributeEntityService.getAttributes(entityName, loading),
      empty: [],
      loading$: this.isLoadingAttributes$,
      retryOn$: this.attributeEntityService.changes$
    }).pipe(takeUntilDestroyed(this.destroyRef));
  }

  // Shows the operator and value inputs for the attribute the node already has, and hides them while the list does not know it.
  // Does not write to the model. An empty list is no answer: the columns are loading, or there is no metadata
  private setupSelectedAttribute() {
    this.attributes$.subscribe(attributes => {
      this.knownAttributes = attributes;

      if (attributes.length > 0) {
        this.selectedAttribute$.next(this.findAttributeModel(this.committedAttribute) ?? null);
      }
    });
  }

  /** The clear button of the Column field: the column goes, and the operator and the value with it. */
  clearAttribute() {
    const inputId = 'condition-attribute';
    returnFocusAfterQuestion(inputId, () => this.unparsedEdits.run(() => {
      this.attributeFormControl.setValue('');
      this.commitAttribute('');
    }));

    if (!this.unparsedEdits.asking) {
      focusKeepingListClosed(document.getElementById(inputId));
    }
  }

  // The control reports every change of the text; only a value taken from the list is committed here,
  // a typed name is committed by Enter or by the change event of the input
  private commitPickedAttribute(value: string | null) {
    const pickedBeforeQuestion = this.pickedAtQuestion === value;
    this.pickedAtQuestion = null;

    if (value && (pickedBeforeQuestion || this.isPicked(value))) {
      this.commitAttribute(value);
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
    if (!this.isCommittedAttribute(attribute.logicalName) && !this.committedAttributeIsUnknown()) {
      this.resetOperatorAndValue();
    }

    this.committedAttribute = attribute.logicalName;
    this.selectedNode().setAttribute(this.conditionAttribute, attribute.logicalName);
    this.selectedAttribute$.next(attribute);
  }

  // An empty name that the node already had (no attribute, from the XML) is not a user's change, so nothing is reset
  private commitClearedAttribute() {
    if (!this.committedAttribute) {
      return;
    }

    this.resetOperatorAndValue();
    this.committedAttribute = '';
    this.selectedAttribute$.next(null);
  }

  // With a list, the inputs go and the operator and the value stay, to come back when the name is a column again.
  // While the columns are loading a name cannot be checked, but the node already holds it: the operator
  // and the value of the previous attribute must go now, the user may leave the node before the list arrives
  private commitUncheckedAttribute(value: string) {
    if (this.isCommittedAttribute(value)) {
      return;
    }

    if (this.knownAttributes.length === 0) {
      this.resetOperatorAndValue();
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

  private resetOperatorAndValue() {
    const selectedNode = this.selectedNode();
    this.multiValueNodesService.clearValueNodes(selectedNode);
    selectedNode.removeAttribute(this.conditionValue.EditorName);
    selectedNode.removeAttribute(AttributeData.Condition.ValueOf.EditorName);
    // Removed and added again, not overwritten: the operator inputs follow added and removed attributes
    selectedNode.removeAttribute(this.conditionOperator.EditorName);
    selectedNode.setAttribute(this.conditionOperator, FilterStaticData.DefaultOperator);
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
