import { FloatFieldComponent } from '../../../../shared/float-field/float-field.component';
import { Component, OnChanges, OnDestroy, SimpleChanges, ChangeDetectionStrategy, Input } from '@angular/core';
import { BaseFormComponent } from '../base-form.component';
import { FormBuilder, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { EntityModel } from 'src/app/models/incoming/environment/entity-model';
import { BehaviorSubject, Observable, Subject } from 'rxjs';
import { debounceTime, distinctUntilChanged, filter, map, startWith, takeUntil, tap } from 'rxjs/operators';
import { EntityEntityService } from '../../../services/entity-services/entity-entity.service';
import { AttributeData } from '../../../models/constants/attribute-data';
import { QueryNode } from '../../../models/query-node';
import { CommonModule } from '@angular/common';
import { QuickActionsComponent } from '../quick-actions/quick-actions.component';
import { FormsModule } from '@angular/forms';
import { suggestions$, warm$ } from '../helpers/suggestions';
import { listOrEmpty$ } from '../helpers/entity-metadata';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { NgIcon } from '@ng-icons/core';
import { HlmAutocompleteImports } from '@spartan-ng/helm/autocomplete';
import { HlmInputGroupImports } from '@spartan-ng/helm/input-group';
import { HlmSpinner } from '@spartan-ng/helm/spinner';
import { AutocompleteFieldDirective } from '../helpers/autocomplete-field.directive';
@Component({
    imports: [
        FloatFieldComponent,
        AutocompleteFieldDirective,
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
    selector: 'app-entity-form',
    templateUrl: './entity-form.component.html',
    styleUrls: ['./entity-form.component.css'],
    changeDetection: ChangeDetectionStrategy.OnPush
})

export class EntityFormComponent extends BaseFormComponent implements OnDestroy, OnChanges {
    private destroy$ = new Subject<void>();
    @Input() selectedNode: QueryNode;
    entityForm: FormGroup;
    filteredEntities$: Observable<EntityModel[]>;

    readonly isLoading$ = new BehaviorSubject<boolean>(false);

    private nameAttributeData = AttributeData.Entity.Name;

    private nameInputName = this.nameAttributeData.EditorName;

    constructor(
        private entityService: EntityEntityService,
        private fb: FormBuilder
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
        const name = this.getAttribute(this.nameAttributeData, this.selectedNode)?.value$.value ?? '';

        this.entityForm = this.fb.group({
            [this.nameAttributeData.EditorName]: [name]
        });

        // Form input -> model
        this.setupFormToModelBindings();

        this.setupEntityAutocomplete();

        // Model -> Form input
        this.setupModelToFormBindings();
    }

    private setupFormToModelBindings() {
        this.entityForm.get(this.nameInputName).valueChanges.pipe(
            distinctUntilChanged(),
            debounceTime(50),
            takeUntil(this.destroy$),
        ).subscribe(value => {
            this.updateAttribute(this.nameAttributeData, this.selectedNode, value);
        });
    }

    private setupModelToFormBindings() {
        const controlBindings = [
            { editorName: this.nameAttributeData.EditorName, control: this.nameInputName }
        ];

        this.selectedNode.attributes$.pipe(
            takeUntil(this.destroy$),
            filter(attributes => attributes.length > 0),
        ).subscribe(attributes => {
            controlBindings.forEach(({ editorName, control }) => {
                const attr = attributes.find(a => a.editorName === editorName);
                if (attr) {
                    attr.value$.pipe(
                        takeUntil(this.destroy$),
                        distinctUntilChanged()
                    ).subscribe(value => {
                        const formValue = this.entityForm.get(control).value;
                        if (formValue !== value) {
                            this.entityForm.get(control).setValue(value, { emitEvent: false });
                            this.formCdr.markForCheck();
                        }
                    });
                }
            });
        });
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
            this.destroy$
        );
    }

    ngOnDestroy() {
        this.destroy$.next();
        this.destroy$.complete();
    }
}
