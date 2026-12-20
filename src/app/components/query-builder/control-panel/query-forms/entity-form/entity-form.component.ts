import { FloatFieldComponent } from '../../../../shared/float-field/float-field.component';
import { Component, OnInit, OnDestroy, ChangeDetectionStrategy, ChangeDetectorRef, DestroyRef, ElementRef, inject, input } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { EntityModel } from 'src/app/models/incoming/environment/entity-model';
import { BehaviorSubject, Observable, combineLatest } from 'rxjs';
import { debounceTime, distinctUntilChanged, map, tap } from 'rxjs/operators';
import { SessionStore } from 'src/app/services/session-store';
import { EntityEntityService } from '../../../services/entity-services/entity-entity.service';
import { AttributeEntityService } from '../../../services/entity-services/attribute-entity.service';
import { NodeTreeService } from '../../../services/node-tree.service';
import { AttributeData } from '../../../models/constants/attribute-data';
import { QueryNode } from '../../../models/query-node';
import { CommonModule } from '@angular/common';
import { FormShellComponent } from '../shared/form-shell.component';
import { FormsModule } from '@angular/forms';
import { bindControlToAttribute } from '../helpers/attribute-binding';
import { suggestions$, warm$ } from '../helpers/suggestions';
import { clearAndFocus } from '../helpers/clear-field';
import { resolveEntityName, highlightedOption } from '../helpers/entity-name';
import { listOrEmpty$ } from '../helpers/entity-metadata';
import { EntityColumnsNote, columnListSourceOf, entityColumnsNote$ } from '../helpers/entity-columns-note';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { NgIcon } from '@ng-icons/core';
import { HlmAutocompleteImports } from '@spartan-ng/helm/autocomplete';
import { HlmInputGroupImports } from '@spartan-ng/helm/input-group';
import { HlmSpinner } from '@spartan-ng/helm/spinner';
import { AutocompleteFieldDirective } from '../helpers/autocomplete-field.directive';
import { FieldErrorComponent } from '../shared/field-error.component';
import { EntityColumnsNoteComponent } from '../shared/entity-columns-note.component';
import { FieldErrorsDirective } from '../shared/field-errors.directive';
import { FormErrors, FormErrorsFactory } from '../shared/form-errors';
import { UnplacedErrorsComponent } from '../shared/unplaced-errors.component';
import { UnparsedEditsService } from '../../../services/unparsed-edits.service';
/** What the list of entities says when it has nothing to show. */
export type EmptyEntitiesReason = 'no-environment' | 'loading' | 'load-failed' | 'no-match';

const ENTITY_INPUT_ID = 'entity-name';

@Component({
    imports: [
        FloatFieldComponent,
        AutocompleteFieldDirective,
        FieldErrorComponent,
        EntityColumnsNoteComponent,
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

export class EntityFormComponent implements OnInit, OnDestroy {
    private entityService = inject(EntityEntityService);
    private fb = inject(FormBuilder);
    private destroyRef = inject(DestroyRef);
    private cdr = inject(ChangeDetectorRef);
    private formErrors = inject(FormErrorsFactory);
    private session = inject(SessionStore);
    private nodeTree = inject(NodeTreeService);
    private attributeService = inject(AttributeEntityService);
    private hostElement = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    private unparsedEdits = inject(UnparsedEditsService);

    errors: FormErrors;

    readonly selectedNode = input<QueryNode>(undefined);
    entityForm: FormGroup;
    filteredEntities$: Observable<EntityModel[]>;

    readonly isLoading$ = new BehaviorSubject<boolean>(false);
    private readonly loadFailed$ = new BehaviorSubject<boolean>(false);
    emptyReason$: Observable<EmptyEntitiesReason>;
    columnsNote$: Observable<EntityColumnsNote | null>;

    /** The latest list of entities of the environment: a snapshot for matching typed names. */
    private knownEntities: EntityModel[] = [];

    constructor() {
        // Capture phase: the autocomplete selects the highlighted option on Enter, then closes and forgets it
        this.hostElement.addEventListener('keydown', this.onEnterBeforeAutocomplete, true);
    }

    private nameAttributeData = AttributeData.Entity.Name;

    private nameInputName = this.nameAttributeData.EditorName;

    ngOnInit() {
        this.errors = this.formErrors.create(this.selectedNode(), { [AttributeData.Entity.Name.EditorName]: 'afterLeave' }, this.destroyRef);

        this.entityForm = this.fb.group({
            [this.nameInputName]: ['']
        });

        // The question comes with the first typed character, not when the field is left
        this.unparsedEdits.guardControls(this.nameControl);

        // The node follows the field only when the name is committed; here the field follows the node
        bindControlToAttribute(this.nameControl, this.selectedNode(), this.nameAttributeData, this.destroyRef, { canWrite: () => false, changeDetector: this.cdr });

        this.nameControl.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(value => {
            this.errors.field(this.nameInputName).typing();
            if (!value && this.currentName()) {
                this.commitName('');
            }
        });

        this.setupEntityAutocomplete();
        this.setupEmptyReason();
        this.columnsNote$ = entityColumnsNote$(this.selectedNode(), this.nodeTree, columnListSourceOf(this.attributeService));
    }

    ngOnDestroy() {
        this.hostElement.removeEventListener('keydown', this.onEnterBeforeAutocomplete, true);
    }

    get nameControl() {
        return this.entityForm.get(this.nameInputName);
    }

    private currentName(): string {
        return this.selectedNode().findAttribute(this.nameInputName)?.value$.value ?? '';
    }

    /** The text of the field becomes the entity of the node. */
    commitName(text: string | null) {
        const name = resolveEntityName(text, this.knownEntities);
        const current = this.currentName();
        if (name === current) {
            // Nothing changed: the field shows the entity again (the typed text may have had spaces around it)
            this.nameControl.setValue(current, { emitEvent: false });
            return;
        }
        this.selectedNode().setAttribute(this.nameAttributeData, name);
    }

    /** Takes the text of the field as the entity when the field is left. */
    onBlur(event: FocusEvent) {
        // The clear button is part of the field: focus moving between it and the input is not leaving the field
        const field = event.currentTarget as HTMLElement | null;
        if (field?.contains(event.relatedTarget as Node | null)) {
            return;
        }
        this.commitName(this.nameControl.value);
        this.errors.field(this.nameInputName).leave(event);
    }

    clear() {
        clearAndFocus(this.nameControl, ENTITY_INPUT_ID);
    }

    pick(entity: string) {
        this.unparsedEdits.run(() => {
            this.nameControl.setValue(entity);
            this.commitName(entity);
        });
    }

    // There is no event of a pick in the autocomplete: typing and picking both change its value. Enter is read
    // before the autocomplete handles it, from the option it is about to select; a click goes through the option.
    private onEnterBeforeAutocomplete = (event: KeyboardEvent) => {
        const input = event.target;
        if (event.key !== 'Enter' || !(input instanceof HTMLInputElement) || input.id !== ENTITY_INPUT_ID) {
            return;
        }
        this.errors.field(this.nameInputName).enter();
        const name = highlightedOption(input, 'data-entity-option') ?? this.nameControl.value;
        this.unparsedEdits.run(() => this.commitName(name));
    };

    /** The first reason that holds wins: no environment, a load in progress, a failed load. */
    private setupEmptyReason() {
        this.emptyReason$ = combineLatest([
            this.session.environment$.pipe(map(environment => !!environment)),
            this.isLoading$,
            this.loadFailed$
        ]).pipe(
            map(([hasEnvironment, loading, failed]): EmptyEntitiesReason =>
                !hasEnvironment ? 'no-environment' : loading ? 'loading' : failed ? 'load-failed' : 'no-match'),
            distinctUntilChanged()
        );
    }

    private setupEntityAutocomplete() {
        const entities$ = listOrEmpty$(() => this.entityService.getEntities(this.isLoading$), {
            empty: [] as EntityModel[],
            loading$: this.isLoading$,
            failed$: this.loadFailed$,
            retryOn$: this.entityService.changes$
        }, 'of entities').pipe(tap(entities => this.knownEntities = entities ?? []));

        this.filteredEntities$ = warm$(
            suggestions$(this.nameControl, entities$).pipe(debounceTime(50)),
            this.destroyRef
        );
    }
}
