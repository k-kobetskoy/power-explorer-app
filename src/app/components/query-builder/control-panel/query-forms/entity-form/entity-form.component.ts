import { FloatFieldComponent } from '../../../../shared/float-field/float-field.component';
import { Component, OnInit, OnDestroy, ChangeDetectionStrategy, ChangeDetectorRef, DestroyRef, ElementRef, inject, input, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { EntityModel } from 'src/app/models/incoming/environment/entity-model';
import { BehaviorSubject, Observable } from 'rxjs';
import { debounceTime, map, tap } from 'rxjs/operators';
import { SessionStore } from 'src/app/services/session-store';
import { SignInState } from 'src/app/tabs/sign-in-state';
import { EntityEntityService } from '../../../services/entity-services/entity-entity.service';
import { AttributeEntityService } from '../../../services/entity-services/attribute-entity.service';
import { AttributeData } from '../../../models/constants/attribute-data';
import { CommonModule } from '@angular/common';
import { FormShellComponent } from '../shared/form-shell.component';
import { ColumnsEntryComponent } from '../column-picker/columns-entry.component';
import { FormsModule } from '@angular/forms';
import { setAttribute } from '../../../core/field-commands';
import { QueryStore } from '../../../store/query-store';
import { NodeBinding } from '../helpers/node-binding';
import { filteredSuggestions$, warm$ } from '../helpers/suggestions';
import { ListFilterEmptyPipe } from '../../../list-filter/list-filter-empty.pipe';
import { ListFilterFooterComponent } from '../../../list-filter/list-filter-footer.component';
import { ListFilterView } from '../../../models/list-filter';
import { ListFilterService } from '../../../services/list-filter.service';
import { clearAndFocus } from '../helpers/clear-field';
import { resolveEntityName, highlightedOption, namesEntity } from '../helpers/entity-name';
import { listOrEmpty$ } from '../helpers/entity-metadata';
import { EmptyListReason, emptyListReason$, waitsForSignIn$ } from '../helpers/empty-list-reason';
import { EntityColumnsNote, columnListSourceOf, entityColumnsNote$ } from '../helpers/entity-columns-note';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { NgIcon } from '@ng-icons/core';
import { HlmAutocompleteImports } from '@spartan-ng/helm/autocomplete';
import { HlmInputGroupImports } from '@spartan-ng/helm/input-group';
import { HlmSpinner } from '@spartan-ng/helm/spinner';
import { AutocompleteFieldDirective } from '../helpers/autocomplete-field.directive';
import { FieldErrorComponent } from '../shared/field-error.component';
import { EntityColumnsNoteComponent } from '../shared/entity-columns-note.component';
import { EmptyEntitiesComponent } from '../shared/empty-entities.component';
import { FieldErrorsDirective } from '../shared/field-errors.directive';
import { FormErrors, FormErrorsFactory } from '../shared/form-errors';
import { QueryChecksService } from '../../../services/query-checks.service';
import { UnplacedErrorsComponent } from '../shared/unplaced-errors.component';
import { UnparsedEditsService } from '../../../services/unparsed-edits.service';
const ENTITY_INPUT_ID = 'entity-name';

@Component({
    imports: [
        FloatFieldComponent,
        AutocompleteFieldDirective,
        FieldErrorComponent,
        EntityColumnsNoteComponent,
        EmptyEntitiesComponent,
        ListFilterFooterComponent,
        FieldErrorsDirective,
        UnplacedErrorsComponent,
        NgIcon,
        HlmSpinner,
        HlmInputGroupImports,
        HlmAutocompleteImports,
        HlmButtonImports,
        CommonModule,
        ReactiveFormsModule,
        ColumnsEntryComponent,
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
    private checks = inject(QueryChecksService);
    private session = inject(SessionStore);
    private signInState = inject(SignInState);
    private store = inject(QueryStore);
    private attributeService = inject(AttributeEntityService);
    private hostElement = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    private unparsedEdits = inject(UnparsedEditsService);
    private listFilter = inject(ListFilterService);

    errors: FormErrors;

    readonly nodeId = input.required<string>();
    private node: NodeBinding;
    entityForm: FormGroup;
    filteredEntities$: Observable<EntityModel[]>;
    entityFilter$: Observable<ListFilterView>;

    readonly isLoading$ = new BehaviorSubject<boolean>(false);
    private readonly loadFailed$ = new BehaviorSubject<boolean>(false);
    emptyReason$: Observable<EmptyListReason>;
    columnsNote$: Observable<EntityColumnsNote | null>;

    /** The latest list of entities of the environment: a snapshot for matching typed names. */
    private knownEntities: EntityModel[] = [];
    private readonly listedEntities$ = new BehaviorSubject<EntityModel[]>([]);

    private readonly nameList = viewChild.required<AutocompleteFieldDirective>('nameList');

    constructor() {
        // Capture phase: the autocomplete selects the highlighted option on Enter, then closes and forgets it
        this.hostElement.addEventListener('keydown', this.onEnterBeforeAutocomplete, true);
    }

    private nameAttributeData = AttributeData.Entity.Name;

    private nameInputName = this.nameAttributeData.EditorName;

    ngOnInit() {
        this.node = new NodeBinding(this.store, this.nodeId(), this.destroyRef);
        this.errors = this.formErrors.create(this.nodeId(), { [AttributeData.Entity.Name.EditorName]: 'afterLeave' }, this.destroyRef);

        this.entityForm = this.fb.group({
            [this.nameInputName]: ['']
        });

        // The question comes with the first typed character, not when the field is left
        this.unparsedEdits.guardControls(this.nameControl);

        // The node follows the field only when the name is committed; here the field follows the node
        this.node.follow(this.nameControl, this.nameInputName, { changeDetector: this.cdr });

        this.nameControl.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(value => {
            this.errors.field(this.nameInputName).typing();
            if (!value && this.currentName()) {
                this.commitName('');
            }
        });

        this.setupEntityAutocomplete();
        this.setupEmptyReason();
        this.columnsNote$ = entityColumnsNote$(
            this.nodeId(), this.store, this.checks.entityName$(this.nodeId()), columnListSourceOf(this.attributeService));
    }

    ngOnDestroy() {
        this.hostElement.removeEventListener('keydown', this.onEnterBeforeAutocomplete, true);
    }

    get nameControl() {
        return this.entityForm.get(this.nameInputName)!;
    }

    private currentName(): string {
        return this.node.value(this.nameInputName) ?? '';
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
        this.node.dispatch(setAttribute(this.nodeId(), this.nameInputName, name));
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
        const text = this.nameControl.value;
        const typedWins = this.nameList().keepTypedName(namesEntity(text, this.knownEntities));
        const highlighted = typedWins ? null : highlightedOption(input, 'data-entity-option');
        this.unparsedEdits.run(() => this.commitName(highlighted ?? text));
    };

    private setupEmptyReason() {
        this.emptyReason$ = emptyListReason$(this.session.environment$.pipe(map(environment => !!environment)),
            waitsForSignIn$(this.signInState.needed$, this.listedEntities$), this.isLoading$, this.loadFailed$);
    }

    private setupEntityAutocomplete() {
        const entities$ = listOrEmpty$(() => this.entityService.getEntities(this.isLoading$), {
            empty: [] as EntityModel[],
            loading$: this.isLoading$,
            failed$: this.loadFailed$,
            retryOn$: this.entityService.changes$
        }, 'of entities').pipe(tap(entities => {
            this.knownEntities = entities ?? [];
            this.listedEntities$.next(this.knownEntities);
        }));

        const list$ = warm$(
            filteredSuggestions$(this.nameControl, entities$, this.listFilter.tables$()).pipe(debounceTime(50)),
            this.destroyRef
        );
        this.filteredEntities$ = list$.pipe(map(list => list.items));
        this.entityFilter$ = list$.pipe(map(list => list.filter));
    }
}
