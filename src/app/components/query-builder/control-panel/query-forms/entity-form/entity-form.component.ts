import { FloatFieldComponent } from '../../../../shared/float-field/float-field.component';
import { Component, OnInit, ChangeDetectionStrategy, ChangeDetectorRef, DestroyRef, inject, input } from '@angular/core';
import { FormBuilder, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { EntityModel } from 'src/app/models/incoming/environment/entity-model';
import { BehaviorSubject, Observable } from 'rxjs';
import { debounceTime } from 'rxjs/operators';
import { EntityEntityService } from '../../../services/entity-services/entity-entity.service';
import { AttributeData } from '../../../models/constants/attribute-data';
import { QueryNode } from '../../../models/query-node';
import { CommonModule } from '@angular/common';
import { FormShellComponent } from '../shared/form-shell.component';
import { FormsModule } from '@angular/forms';
import { bindControlToAttribute } from '../helpers/attribute-binding';
import { suggestions$, warm$ } from '../helpers/suggestions';
import { listOrEmpty$ } from '../helpers/entity-metadata';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { NgIcon } from '@ng-icons/core';
import { HlmAutocompleteImports } from '@spartan-ng/helm/autocomplete';
import { HlmInputGroupImports } from '@spartan-ng/helm/input-group';
import { HlmSpinner } from '@spartan-ng/helm/spinner';
import { AutocompleteFieldDirective } from '../helpers/autocomplete-field.directive';
import { FieldErrorComponent } from '../shared/field-error.component';
import { FieldErrorsDirective } from '../shared/field-errors.directive';
import { FormErrors, FormErrorsFactory } from '../shared/form-errors';
import { UnplacedErrorsComponent } from '../shared/unplaced-errors.component';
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
    selector: 'app-entity-form',
    templateUrl: './entity-form.component.html',
    styleUrls: ['./entity-form.component.css'],
    changeDetection: ChangeDetectionStrategy.OnPush
})

export class EntityFormComponent implements OnInit {
    private entityService = inject(EntityEntityService);
    private fb = inject(FormBuilder);
    private destroyRef = inject(DestroyRef);
    private cdr = inject(ChangeDetectorRef);
    private formErrors = inject(FormErrorsFactory);

    errors: FormErrors;

    readonly selectedNode = input<QueryNode>(undefined);
    entityForm: FormGroup;
    filteredEntities$: Observable<EntityModel[]>;

    readonly isLoading$ = new BehaviorSubject<boolean>(false);

    private nameAttributeData = AttributeData.Entity.Name;

    private nameInputName = this.nameAttributeData.EditorName;

    ngOnInit() {
        this.errors = this.formErrors.create(this.selectedNode(), { [AttributeData.Entity.Name.EditorName]: 'afterLeave' }, this.destroyRef);

        this.entityForm = this.fb.group({
            [this.nameInputName]: ['']
        });

        bindControlToAttribute(this.entityForm.get(this.nameInputName), this.selectedNode(), this.nameAttributeData, this.destroyRef, { debounce: 50, changeDetector: this.cdr });

        this.setupEntityAutocomplete();
    }

    private setupEntityAutocomplete() {
        const control = this.entityForm.get(this.nameInputName);
        const entities$ = listOrEmpty$(() => this.entityService.getEntities(this.isLoading$), {
            empty: [] as EntityModel[],
            loading$: this.isLoading$,
            retryOn$: this.entityService.changes$
        }, 'of entities');

        this.filteredEntities$ = warm$(
            suggestions$(control, entities$).pipe(debounceTime(50)),
            this.destroyRef
        );
    }
}
