import { Component, OnChanges, OnDestroy, SimpleChanges, ChangeDetectionStrategy, Input, ChangeDetectorRef } from '@angular/core';
import { FormBuilder, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { Observable, Subject, debounceTime, BehaviorSubject } from 'rxjs';
import { AttributeModel } from 'src/app/models/incoming/attrubute/attribute-model';
import { AttributeEntityService } from '../../../services/entity-services/attribute-entity.service';
import { BaseFormComponent } from '../base-form.component';
import { AttributeData } from '../../../models/constants/attribute-data';
import { QueryNode } from '../../../models/query-node';
import { CommonModule } from '@angular/common';
import { QuickActionsComponent } from '../quick-actions/quick-actions.component';
import { FormsModule } from '@angular/forms';
import { NodeTreeService } from '../../../services/node-tree.service';
import { NodeActionsComponent } from '../node-actions/node-actions.component';
import { bindControlToAttribute } from '../helpers/attribute-binding';
import { parentEntityMetadata$ } from '../helpers/entity-metadata';
import { suggestions$, warm$ } from '../helpers/suggestions';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { NgIcon } from '@ng-icons/core';
import { HlmAutocompleteImports } from '@spartan-ng/helm/autocomplete';
import { HlmInputGroupImports } from '@spartan-ng/helm/input-group';
import { HlmLabel } from '@spartan-ng/helm/label';
import { HlmSpinner } from '@spartan-ng/helm/spinner';
import { AutocompleteFieldDirective } from '../helpers/autocomplete-field.directive';

@Component({
    imports: [
        AutocompleteFieldDirective,
        HlmLabel,
        NgIcon,
        HlmSpinner,
        HlmInputGroupImports,
        HlmAutocompleteImports,
        HlmButtonImports,
        CommonModule,
        ReactiveFormsModule,
        QuickActionsComponent,
        FormsModule,
        NodeActionsComponent
    ],
    selector: 'app-attribute-form',
    templateUrl: './attribute-form.component.html',
    styleUrls: ['./attribute-form.component.css'],
    changeDetection: ChangeDetectionStrategy.OnPush
})

export class AttributeFormComponent extends BaseFormComponent implements OnDestroy, OnChanges {
  private destroy$ = new Subject<void>();

  @Input() selectedNode: QueryNode;

  attributeForm: FormGroup;
  filteredAttributes$: Observable<AttributeModel[]>;

  // Add loading indicator state
  readonly isLoadingAttributes$ = new BehaviorSubject<boolean>(false);
  private nameAttributeData = AttributeData.Attribute.Name;
  private aliasAttributeData = AttributeData.Attribute.Alias;

  private nameInputName = this.nameAttributeData.EditorName;
  private aliasInputName = this.aliasAttributeData.EditorName;

  constructor(
    private attributeService: AttributeEntityService,
    private fb: FormBuilder,
    private nodeTreeProcessorService: NodeTreeService,
  ) {
    super();
  }

  ngOnChanges(changes: SimpleChanges) {
    if (changes['selectedNode'] && this.selectedNode) {
      this.destroy$.next();
      this.initializeForm();
    }
  }

  private initializeForm() {
    this.attributeForm = this.fb.group({
      [this.nameInputName]: [''],
      [this.aliasInputName]: ['']
    });

    // Before the bindings fill the inputs: the list starts unfiltered
    this.setupAttributeAutocomplete();

    this.setupBindings();
  }

  private setupBindings() {
    [this.nameAttributeData, this.aliasAttributeData].forEach(attributeData => {
      const control = this.attributeForm.get(attributeData.EditorName);

      bindControlToAttribute(control, this.selectedNode, attributeData, this.destroy$, { debounce: 50 });
    });
  }

  private setupAttributeAutocomplete() {
    const attributes$ = parentEntityMetadata$<AttributeModel[]>(this.selectedNode.getParentEntity(), {
      load: (entityName, loading) => this.attributeService.getAttributes(entityName, loading),
      empty: [],
      loading$: this.isLoadingAttributes$,
      retryOn$: this.attributeService.changes$
    });

    this.filteredAttributes$ = warm$(
      suggestions$(this.attributeForm.get(this.nameInputName), attributes$, this.nodeTreeProcessorService.hiddenSuggestions$(this.selectedNode)).pipe(debounceTime(50)),
      this.destroy$
    );
  }

  ngOnDestroy() {
    this.destroy$.next();
    this.destroy$.complete();
  }
}