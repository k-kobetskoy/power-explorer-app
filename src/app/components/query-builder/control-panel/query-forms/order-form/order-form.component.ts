import { FloatFieldComponent } from '../../../../shared/float-field/float-field.component';
import { isFetchXmlTrue } from 'src/app/components/query-builder/models/fetch-xml-boolean';
import { Component, OnInit, ChangeDetectionStrategy, ChangeDetectorRef, DestroyRef, inject, input } from '@angular/core';
import { FormControl, FormsModule, ReactiveFormsModule    } from '@angular/forms';
import { BehaviorSubject, Observable } from 'rxjs';
import { AttributeModel } from 'src/app/models/incoming/attrubute/attribute-model';
import { AttributeEntityService } from '../../../services/entity-services/attribute-entity.service';
import { NodeTreeService } from '../../../services/node-tree.service';
import { QueryNode } from '../../../models/query-node';
import { AttributeData } from '../../../models/constants/attribute-data';
import { CommonModule } from '@angular/common';
import { FormShellComponent } from '../shared/form-shell.component';
import { bindControlToAttribute } from '../helpers/attribute-binding';
import { columnOwnerMetadata$ } from '../helpers/entity-metadata';
import { orderSortHint$ } from '../helpers/order-sort-hint';
import { suggestions$, warm$ } from '../helpers/suggestions';
import { HlmButtonImports } from '@spartan-ng/helm/button';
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
  private unparsedEdits = inject(UnparsedEditsService);

  errors: FormErrors;
  readonly clearAndFocus = clearAndFocus;

  readonly isLoadingAttributes$ = new BehaviorSubject<boolean>(false);
  filteredAttributes$: Observable<AttributeModel[]>;
  sortHint$: Observable<string | null>;

  attributeFormControl = new FormControl('');
  descendingFormControl = new FormControl(false);

  readonly selectedNode = input<QueryNode>(undefined);

  ngOnInit() {
    this.errors = this.formErrors.create(this.selectedNode(), {
      [AttributeData.Order.Entity.EditorName]: 'immediately',
      [AttributeData.Order.Attribute.EditorName]: 'afterLeave',
      [AttributeData.Order.Desc.EditorName]: 'immediately'
    }, this.destroyRef);

    this.setupBindings();

    this.setupAttributeAutocomplete();
  }

  private setupBindings() {
    const selectedNode = this.selectedNode();
    this.unparsedEdits.guardControls(this.attributeFormControl, this.descendingFormControl);

    bindControlToAttribute(this.attributeFormControl, selectedNode, AttributeData.Order.Attribute, this.destroyRef, { changeDetector: this.cdr });

    bindControlToAttribute<boolean>(this.descendingFormControl, selectedNode, AttributeData.Order.Desc, this.destroyRef, {
      fromModel: value => isFetchXmlTrue(value),
      toModel: value => value.toString()
    });
  }

  private setupAttributeAutocomplete() {
    const attributes$ = columnOwnerMetadata$<AttributeModel[]>(this.selectedNode(), {
      load: (entityName, loading) => this.attributeService.getAttributes(entityName, loading),
      empty: [],
      loading$: this.isLoadingAttributes$,
      retryOn$: this.attributeService.changes$
    });

    this.sortHint$ = orderSortHint$(this.selectedNode(), attributes$);
    this.filteredAttributes$ = warm$(suggestions$(this.attributeFormControl, attributes$, this.nodeTreeService.hiddenSuggestions$(this.selectedNode())), this.destroyRef);
  }
}
