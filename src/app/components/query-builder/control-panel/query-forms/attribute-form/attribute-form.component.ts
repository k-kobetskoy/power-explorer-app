import { FloatFieldComponent } from '../../../../shared/float-field/float-field.component';
import { Component, OnInit, ChangeDetectionStrategy, ChangeDetectorRef, DestroyRef, inject, input } from '@angular/core';
import { FormBuilder, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { Observable, debounceTime, BehaviorSubject } from 'rxjs';
import { AttributeModel } from 'src/app/models/incoming/attrubute/attribute-model';
import { AttributeEntityService } from '../../../services/entity-services/attribute-entity.service';
import { AttributeData } from '../../../models/constants/attribute-data';
import { QueryNode } from '../../../models/query-node';
import { CommonModule } from '@angular/common';
import { FormShellComponent } from '../shared/form-shell.component';
import { FormsModule } from '@angular/forms';
import { NodeTreeService } from '../../../services/node-tree.service';
import { bindControlToAttribute } from '../helpers/attribute-binding';
import { parentEntityMetadata$ } from '../helpers/entity-metadata';
import { suggestions$, warm$ } from '../helpers/suggestions';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { NgIcon } from '@ng-icons/core';
import { HlmAutocompleteImports } from '@spartan-ng/helm/autocomplete';
import { HlmInputGroupImports } from '@spartan-ng/helm/input-group';
import { HlmSpinner } from '@spartan-ng/helm/spinner';
import { AutocompleteFieldDirective } from '../helpers/autocomplete-field.directive';
import { clearAndFocus } from '../helpers/clear-field';
import { FieldErrorComponent } from '../shared/field-error.component';
import { FieldErrorsDirective } from '../shared/field-errors.directive';
import { FormErrors, FormErrorsFactory } from '../shared/form-errors';
import { UnplacedErrorsComponent } from '../shared/unplaced-errors.component';
import { UnparsedEditsService } from '../../../services/unparsed-edits.service';

@Component({
    imports: [
        FloatFieldComponent,
        AutocompleteFieldDirective,
        FieldErrorComponent,
        FieldErrorsDirective,
        UnplacedErrorsComponent,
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
    selector: 'app-attribute-form',
    templateUrl: './attribute-form.component.html',
    styleUrls: ['./attribute-form.component.css'],
    changeDetection: ChangeDetectionStrategy.OnPush
})

export class AttributeFormComponent implements OnInit {
  private attributeService = inject(AttributeEntityService);
  private fb = inject(FormBuilder);
  private nodeTreeProcessorService = inject(NodeTreeService);
  private destroyRef = inject(DestroyRef);
  private cdr = inject(ChangeDetectorRef);
  private formErrors = inject(FormErrorsFactory);

  errors: FormErrors;
  readonly clearAndFocus = clearAndFocus;

  readonly selectedNode = input<QueryNode>(undefined);

  private unparsedEdits = inject(UnparsedEditsService);

  attributeForm: FormGroup;
  filteredAttributes$: Observable<AttributeModel[]>;

  // Add loading indicator state
  readonly isLoadingAttributes$ = new BehaviorSubject<boolean>(false);
  private nameAttributeData = AttributeData.Attribute.Name;
  private aliasAttributeData = AttributeData.Attribute.Alias;

  private nameInputName = this.nameAttributeData.EditorName;
  private aliasInputName = this.aliasAttributeData.EditorName;

  ngOnInit() {
    this.errors = this.formErrors.create(this.selectedNode(), {
      [this.nameAttributeData.EditorName]: 'afterLeave',
      [this.aliasAttributeData.EditorName]: 'immediately'
    }, this.destroyRef);
    this.initializeForm();
  }

  private initializeForm() {
    this.attributeForm = this.fb.group({
      [this.nameInputName]: [''],
      [this.aliasInputName]: ['']
    });

    // Before the bindings fill the inputs: the list starts unfiltered
    this.setupAttributeAutocomplete();

    this.unparsedEdits.guardControls(this.attributeForm.get(this.nameInputName), this.attributeForm.get(this.aliasInputName));

    this.setupBindings();
  }

  private setupBindings() {
    [this.nameAttributeData, this.aliasAttributeData].forEach(attributeData => {
      const control = this.attributeForm.get(attributeData.EditorName);

      bindControlToAttribute(control, this.selectedNode(), attributeData, this.destroyRef, { debounce: 50, changeDetector: this.cdr });
    });
  }

  private setupAttributeAutocomplete() {
    const attributes$ = parentEntityMetadata$<AttributeModel[]>(this.selectedNode().getParentEntity(), {
      load: (entityName, loading) => this.attributeService.getAttributes(entityName, loading),
      empty: [],
      loading$: this.isLoadingAttributes$,
      retryOn$: this.attributeService.changes$
    });

    this.filteredAttributes$ = warm$(
      suggestions$(this.attributeForm.get(this.nameInputName), attributes$, this.nodeTreeProcessorService.hiddenSuggestions$(this.selectedNode())).pipe(debounceTime(50)),
      this.destroyRef
    );
  }
}