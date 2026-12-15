import { FloatFieldComponent } from '../../../../shared/float-field/float-field.component';
import { Component, Input, OnChanges, OnDestroy, SimpleChanges, ChangeDetectionStrategy } from '@angular/core';
import { BaseFormComponent } from '../base-form.component';
import { FormControl, FormsModule, ReactiveFormsModule    } from '@angular/forms';
import { BehaviorSubject, Observable, Subject } from 'rxjs';
import { AttributeModel } from 'src/app/models/incoming/attrubute/attribute-model';
import { AttributeEntityService } from '../../../services/entity-services/attribute-entity.service';
import { NodeTreeService } from '../../../services/node-tree.service';
import { QueryNode } from '../../../models/query-node';
import { AttributeData } from '../../../models/constants/attribute-data';
import { CommonModule } from '@angular/common';
import { QuickActionsComponent } from '../quick-actions/quick-actions.component';
import { bindControlToAttribute } from '../helpers/attribute-binding';
import { parentEntityMetadata$ } from '../helpers/entity-metadata';
import { suggestions$, warm$ } from '../helpers/suggestions';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { NgIcon } from '@ng-icons/core';
import { HlmAutocompleteImports } from '@spartan-ng/helm/autocomplete';
import { HlmInputGroupImports } from '@spartan-ng/helm/input-group';
import { HlmLabel } from '@spartan-ng/helm/label';
import { HlmSpinner } from '@spartan-ng/helm/spinner';
import { HlmCheckbox } from '@spartan-ng/helm/checkbox';
import { AutocompleteFieldDirective } from '../helpers/autocomplete-field.directive';

@Component({
    imports: [
        FloatFieldComponent,
        AutocompleteFieldDirective,
        HlmLabel,
        HlmCheckbox,
        NgIcon,
        HlmSpinner,
        HlmInputGroupImports,
        HlmAutocompleteImports,
        HlmButtonImports,
        CommonModule,
        ReactiveFormsModule,
        QuickActionsComponent,
        FormsModule
    ],
    selector: 'app-order-form',
    templateUrl: './order-form.component.html',
    styleUrls: ['./order-form.component.css'],
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class OrderFormComponent extends BaseFormComponent implements OnDestroy, OnChanges {
  private destroy$ = new Subject<void>();
  readonly isLoadingAttributes$ = new BehaviorSubject<boolean>(false);
  filteredAttributes$: Observable<AttributeModel[]>;

  attributeFormControl = new FormControl('');
  descendingFormControl = new FormControl(false);

  @Input() selectedNode: QueryNode;

  constructor(private attributeService: AttributeEntityService, private nodeTreeService: NodeTreeService) {
    super();
  }

  ngOnChanges(changes: SimpleChanges) {
    if (changes['selectedNode'] && this.selectedNode) {
      this.destroy$.next();
      this.initializeForm();
    }
  }

  private initializeForm() {
    this.setupInitialValues();

    this.setupAttributeAutocomplete();

    this.setupBindings();
  }

  private setupBindings() {
    bindControlToAttribute(this.attributeFormControl, this.selectedNode, AttributeData.Order.Attribute, this.destroy$, { changeDetector: this.formCdr });

    bindControlToAttribute<boolean>(this.descendingFormControl, this.selectedNode, AttributeData.Order.Desc, this.destroy$, {
      fromModel: value => value === 'true',
      toModel: value => value.toString()
    });
  }

  private setupInitialValues() {
    // Handle attribute initialization
    const attribute = this.getAttribute(AttributeData.Order.Attribute, this.selectedNode);
    if (attribute && attribute.value$ && attribute.value$.value) {
      this.attributeFormControl.setValue(attribute.value$.value, { emitEvent: false });
    } else {
      this.attributeFormControl.setValue('', { emitEvent: false });
    }

    // Handle descending initialization
    const descending = this.getAttribute(AttributeData.Order.Desc, this.selectedNode);
    if (descending && descending.value$) {
      this.descendingFormControl.setValue(descending.value$.value === 'true', { emitEvent: false });
    } else {
      this.descendingFormControl.setValue(false, { emitEvent: false });
    }
  }

  private setupAttributeAutocomplete() {
    const attributes$ = parentEntityMetadata$<AttributeModel[]>(this.selectedNode.getParentEntity(), {
      load: (entityName, loading) => this.attributeService.getAttributes(entityName, loading),
      empty: [],
      loading$: this.isLoadingAttributes$,
      retryOn$: this.attributeService.changes$
    });

    this.filteredAttributes$ = warm$(suggestions$(this.attributeFormControl, attributes$, this.nodeTreeService.hiddenSuggestions$(this.selectedNode)), this.destroy$);
  }

  ngOnDestroy() {
    this.destroy$.next();
    this.destroy$.complete();
  }
}
