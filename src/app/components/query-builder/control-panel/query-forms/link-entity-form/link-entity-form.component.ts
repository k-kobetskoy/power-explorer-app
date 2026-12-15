import { FloatFieldComponent } from '../../../../shared/float-field/float-field.component';
import { ChangeDetectorRef, Component, ElementRef, OnChanges, OnDestroy, SimpleChanges, ChangeDetectionStrategy, Input, ViewEncapsulation } from '@angular/core';
import { BaseFormComponent } from '../base-form.component';
import { FormControl, FormsModule, ReactiveFormsModule } from '@angular/forms';
import { Observable, Subject, combineLatest, defer, BehaviorSubject, of } from 'rxjs';
import { map, startWith, takeUntil, switchMap, distinctUntilChanged, tap } from 'rxjs/operators';
import { EntityModel } from 'src/app/models/incoming/environment/entity-model';
import { AttributeModel } from 'src/app/models/incoming/attrubute/attribute-model';
import { EntityEntityService } from '../../../services/entity-services/entity-entity.service';
import { AttributeEntityService } from '../../../services/entity-services/attribute-entity.service';
import { QueryNode } from '../../../models/query-node';
import { AttributeData, IAttributeData } from '../../../models/constants/attribute-data';
import { LinkEntityService } from '../../../services/entity-services/link-entity.service';
import { LinkEntityResponseModel } from 'src/app/models/incoming/link/link-entity-response-model';
import { CommonModule } from '@angular/common';
import { QuickActionsComponent } from '../quick-actions/quick-actions.component';
import { bindControlToAttribute } from '../helpers/attribute-binding';
import { MetadataSource, entityNameIsValid$, listOrEmpty$, parentEntityMetadata$, validEntityMetadata$ } from '../helpers/entity-metadata';
import { SUGGESTION_LIMIT, suggestions$, warm$ } from '../helpers/suggestions';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideInfo, lucideLink2, lucideRotateCcw, lucideTriangleAlert, lucideUnlink2 } from '@ng-icons/lucide';
import { HlmAutocompleteImports } from '@spartan-ng/helm/autocomplete';
import { HlmSelectImports } from '@spartan-ng/helm/select';
import { HlmInputGroupImports } from '@spartan-ng/helm/input-group';
import { HlmLabel } from '@spartan-ng/helm/label';
import { HlmSpinner } from '@spartan-ng/helm/spinner';
import { HlmTooltip } from '@spartan-ng/helm/tooltip';
import { HlmCheckbox } from '@spartan-ng/helm/checkbox';
import { HlmAccordionImports } from '@spartan-ng/helm/accordion';
import { HlmToggleGroupImports } from '@spartan-ng/helm/toggle-group';
import { AutocompleteFieldDirective } from '../helpers/autocomplete-field.directive';
import { linkJoinWarnings$ } from '../helpers/join-type-warnings';
import { LinkRelationMemory } from './link-relation-memory';
import { EntityListMode, JoinCard, JoinNote, RelationOption, defaultMode, describeJoin, findMatch, offeredRelation, relationOptions } from './link-join';

/** A link type and what it does, for the Link type list. `value` is what goes into the XML. */
interface LinkTypeOption {
  value: string;
  label: string;
  description: string;
}

interface LinkTypeGroup {
  label: string | null;
  options: LinkTypeOption[];
}

/** The relationships a search shows: at most SUGGESTION_LIMIT, both kinds together. */
export interface FilteredRelations {
  oneToMany: RelationOption[];
  manyToOne: RelationOption[];
}

@Component({
    imports: [
        FloatFieldComponent,
        AutocompleteFieldDirective,
        HlmLabel,
        HlmCheckbox,
        NgIcon,
        HlmSpinner,
        HlmTooltip,
        HlmInputGroupImports,
        HlmSelectImports,
        HlmAutocompleteImports,
        HlmAccordionImports,
        HlmToggleGroupImports,
        HlmButtonImports,
        CommonModule,
        ReactiveFormsModule,
        QuickActionsComponent,
        FormsModule
    ],
    providers: [provideIcons({ lucideInfo, lucideLink2, lucideRotateCcw, lucideTriangleAlert, lucideUnlink2 })],
    selector: 'app-link-entity-form',
    templateUrl: './link-entity-form.component.html',
    changeDetection: ChangeDetectionStrategy.OnPush,
    encapsulation: ViewEncapsulation.None
})
export class LinkEntityFormComponent extends BaseFormComponent implements OnDestroy, OnChanges {
  @Input() selectedNode: QueryNode;

  private destroy$ = new Subject<void>();

  // The linkTypes of the XML, grouped for the list; the descriptions follow Microsoft's link-entity reference
  readonly linkTypes: LinkTypeGroup[] = [
    { label: null, options: [
      { value: '', label: 'Default', description: 'inner, not written to the XML' },
      { value: 'inner', label: 'inner', description: 'Only rows that match in both' },
      { value: 'outer', label: 'outer', description: 'Also parent rows without a match' },
    ] },
    { label: 'Faster inner, one row per parent', options: [
      { value: 'exists', label: 'exists', description: 'EXISTS in the where clause' },
      { value: 'in', label: 'in', description: 'IN in the where clause' },
      { value: 'matchfirstrowusingcrossapply', label: 'matchfirstrowusingcrossapply', description: 'First matching row is enough' },
    ] },
    { label: 'Meant for a link inside a filter', options: [
      { value: 'any', label: 'any', description: 'Parent rows with any match' },
      { value: 'not any', label: 'not any', description: 'Parent rows with no match' },
      { value: 'all', label: 'all', description: 'Matches exist, none pass this link\'s filters' },
      { value: 'not all', label: 'not all', description: 'Same as any, despite the name' },
    ] },
  ];

  /** The text of the Entity field. The node follows it when the user commits it (Enter, blur, a pick, a clear). */
  entityNameFormControl = new FormControl<string | null>('');
  fromAttributeFormControl = new FormControl<string | null>('');
  toAttributeFormControl = new FormControl<string | null>('');
  linkTypeFormControl = new FormControl<string | null>('');
  aliasFormControl = new FormControl<string | null>('');
  intersectFormControl = new FormControl<boolean>(false);
  visibleFormControl = new FormControl<boolean>(false);

  /** Which list the Entity field offers. Form state only: never written to the node or the XML. */
  mode$ = new BehaviorSubject<EntityListMode>('all');
  private modeChosen = false;
  /** What the form last did to From and To; shown by the card until the user edits them. */
  private note$ = new BehaviorSubject<JoinNote>(null);
  /** Opens the Advanced block when a node arrives with Intersect or Visible on. */
  advancedOpened = false;

  // Observables for autocomplete
  filteredEntities$: Observable<EntityModel[]>; // Any entity to link to
  filteredFromAttributes$: Observable<AttributeModel[]>; // From attribute of the new entity
  filteredToAttributes$: Observable<AttributeModel[]>; // To attribute of the parent entity
  filteredRelations$: Observable<FilteredRelations>;

  linkEntities$: Observable<LinkEntityResponseModel>;
  card$: Observable<JoinCard>;
  /** Messages about the types of From and To (see joinTypeWarnings); empty when there is nothing to say or an error shows. */
  typeWarnings$: Observable<string[]>;
  parentName$: Observable<string>;
  parentIsValid$: Observable<boolean>;
  entityName$: Observable<string>;
  entityError$: Observable<string>;
  fromError$: Observable<string>;
  toError$: Observable<string>;
  aliasError$: Observable<string>;
  typeError$: Observable<string>;

  // One spinner per list: a list that is cached, or loaded for another form, does not turn it off
  readonly isLoadingLinkEntities$ = new BehaviorSubject<boolean>(false);
  readonly isLoadingEntities$ = new BehaviorSubject<boolean>(false);
  readonly isLoadingFromAttributes$ = new BehaviorSubject<boolean>(false);
  readonly isLoadingToAttributes$ = new BehaviorSubject<boolean>(false);

  private latestOptions: RelationOption[] = [];

  /** The error of Entity is shown only once the user has finished with the field (blur or Enter), not while typing. */
  entityErrorArmed = false;

  /** The text of an option in the Entity field: the entity of a relationship, or the entity itself. */
  readonly itemToString = (value: string | RelationOption | null): string =>
    typeof value === 'string' ? value : value?.entity ?? '';

  constructor(
    private entityService: EntityEntityService,
    private linkEntityService: LinkEntityService,
    private attributeService: AttributeEntityService,
    private relationMemory: LinkRelationMemory,
    host: ElementRef<HTMLElement>,
    private cdr: ChangeDetectorRef) { super();
      // Capture phase: the autocomplete selects the highlighted option on Enter, then closes and forgets it
      this.hostElement = host.nativeElement;
      this.hostElement.addEventListener('keydown', this.onEnterBeforeAutocomplete, true);
    }

  private hostElement: HTMLElement;

  ngOnChanges(changes: SimpleChanges) {
    if (changes['selectedNode'] && this.selectedNode) {
      this.destroy$.next();
      this.initializeForm();
    }
  }

  private initializeForm() {
    this.setupInitialValues();
    this.note$.next(null);
    this.entityErrorArmed = false;

    this.setupRelationships();
    this.setupEntityAutocomplete();
    this.setupFromAttributeAutocomplete();
    this.setupToAttributeAutocomplete();
    this.setupCard();
    this.setupErrors();
    this.setupTypeWarnings();

    this.setupBindings();
  }

  // ---- Mode ----

  onModeChange(value: EntityListMode | EntityListMode[]) {
    // A single-choice group: the value is one mode
    const mode = Array.isArray(value) ? value[0] : value;
    if (mode && mode !== this.mode$.value) {
      this.modeChosen = true;
      this.mode$.next(mode);
    }
  }

  /** Until the user switches the mode, it follows the parent and the relationships as they arrive. */
  private followDefaultMode() {
    this.modeChosen = false;
    this.mode$.next('all');

    combineLatest([this.parentIsValid$, this.latestOptions$]).pipe(
      takeUntil(this.destroy$)
    ).subscribe(([parentIsValid, options]) => {
      if (!this.modeChosen) {
        const match = findMatch(options, this.currentName(), this.currentValue(AttributeData.Link.From), this.currentValue(AttributeData.Link.To));
        const remembered = offeredRelation(options, this.relationMemory.get(this.selectedNode), this.currentName());
        this.mode$.next(defaultMode(parentIsValid, this.currentName(), match, remembered));
      }
    });
  }

  private latestOptions$: Observable<RelationOption[]>;

  private parentValidity$(): Observable<boolean> {
    return entityNameIsValid$(this.selectedNode.getParentEntity());
  }

  // ---- Relationships ----

  private setupRelationships() {
    const parentEntity = this.selectedNode.getParentEntity();

    this.linkEntities$ = parentEntityMetadata$<LinkEntityResponseModel>(parentEntity, {
      load: (entityName, loading) => this.linkEntityService.getLinkEntities(entityName, loading),
      empty: { OneToManyRelationships: [], ManyToOneRelationships: [] },
      loading$: this.isLoadingLinkEntities$,
      retryOn$: this.linkEntityService.changes$
    }).pipe(takeUntil(this.destroy$));

    this.latestOptions$ = this.linkEntities$.pipe(
      map(linkEntities => {
        const { oneToMany, manyToOne } = relationOptions(linkEntities);
        this.latestOptions = [...oneToMany, ...manyToOne];
        return this.latestOptions;
      })
    );

    this.parentName$ = parentEntity ? parentEntity.attributes$.pipe(
      map(attributes => attributes.find(attribute => attribute.editorName === AttributeData.Entity.Name.EditorName)),
      distinctUntilChanged(),
      switchMap(attribute => attribute ? attribute.value$ : of('')),
      distinctUntilChanged(),
      takeUntil(this.destroy$)
    ) : of('');

    this.filteredRelations$ = warm$(combineLatest([
      // Deferred: the list is opened lazily, so every subscriber starts from the text the control holds then
      defer(() => this.entityNameFormControl.valueChanges.pipe(startWith(this.entityNameFormControl.value || ''))),
      this.linkEntities$,
    ]).pipe(
      map(([searchTerm, linkEntities]) => this.filterRelations(searchTerm, linkEntities))
    ), this.destroy$);

    this.parentIsValid$ = this.parentValidity$().pipe(takeUntil(this.destroy$));
    this.entityName$ = this.attributeValue$(AttributeData.Link.Entity);

    this.followDefaultMode();
  }

  private setupEntityAutocomplete() {
    const entities$ = listOrEmpty$(() => this.entityService.getEntities(this.isLoadingEntities$), {
      empty: [] as EntityModel[],
      loading$: this.isLoadingEntities$,
      retryOn$: this.entityService.changes$
    }, 'of entities');

    this.filteredEntities$ = warm$(suggestions$(this.entityNameFormControl, entities$), this.destroy$);
  }

  private setupFromAttributeAutocomplete() {
    // Only for a valid name: a name being typed is not looked up
    const attributes$ = validEntityMetadata$(this.selectedNode, this.joinAttributes(this.isLoadingFromAttributes$));

    this.filteredFromAttributes$ = warm$(suggestions$(this.fromAttributeFormControl, attributes$), this.destroy$);
  }

  private setupToAttributeAutocomplete() {
    const attributes$ = parentEntityMetadata$(this.selectedNode.getParentEntity(), this.joinAttributes(this.isLoadingToAttributes$));

    this.filteredToAttributes$ = warm$(suggestions$(this.toAttributeFormControl, attributes$), this.destroy$);
  }

  // Columns usable in `from` and `to`, primary keys included
  private joinAttributes(loading$: BehaviorSubject<boolean>): MetadataSource<AttributeModel[]> {
    return {
      load: (entityName, loading) => this.attributeService.getJoinAttributes(entityName, loading),
      empty: [],
      loading$,
      retryOn$: this.attributeService.changes$
    };
  }

  // The matching relationships, at most SUGGESTION_LIMIT for both kinds together
  private filterRelations(search: string, linkEntities: LinkEntityResponseModel): FilteredRelations {
    const text = (search ?? '').toLowerCase();
    const { oneToMany, manyToOne } = relationOptions(linkEntities);
    const matches = (option: RelationOption) => [option.entity, option.relation.SchemaName, option.from, option.to]
      .some(part => part.toLowerCase().includes(text));

    const oneToManyMatches = oneToMany.filter(matches);
    const manyToOneMatches = manyToOne.filter(matches);

    // Each kind gets half of the limit, plus what the other one leaves free
    const oneToManyCount = Math.min(oneToManyMatches.length, Math.max(SUGGESTION_LIMIT / 2, SUGGESTION_LIMIT - manyToOneMatches.length));

    return {
      oneToMany: oneToManyMatches.slice(0, oneToManyCount),
      manyToOne: manyToOneMatches.slice(0, SUGGESTION_LIMIT - oneToManyCount)
    };
  }

  /** The check mark of the Entity list belongs to the relationship the node holds, not to every one with that entity. */
  isChosen(option: RelationOption): boolean {
    return findMatch([option], this.currentName(), this.currentValue(AttributeData.Link.From), this.currentValue(AttributeData.Link.To)) !== null;
  }

  // ---- The card ----

  private setupCard() {
    const name$ = this.attributeValue$(AttributeData.Link.Entity);
    const from$ = this.attributeValue$(AttributeData.Link.From);
    const to$ = this.attributeValue$(AttributeData.Link.To);

    this.card$ = combineLatest([
      this.mode$, this.parentName$, this.parentIsValid$, this.isLoadingLinkEntities$, name$, from$, to$,
      // Before the relationships arrive the card already says that they are loading
      this.latestOptions$.pipe(startWith([] as RelationOption[])), this.note$
    ]).pipe(
      // From and To that match a relationship make it the remembered one, whichever way they got there
      tap(([, , , , name, from, to, options]) => {
        const match = findMatch(options, name, from, to);
        if (match) {
          this.relationMemory.remember(this.selectedNode, match);
        }
      }),
      map(([mode, parentName, parentIsValid, loading, name, from, to, options, note]) =>
        describeJoin({ mode, parentName, parentIsValid, loading, name, from, to, options, note, remembered: this.relationMemory.get(this.selectedNode) })),
      takeUntil(this.destroy$)
    );
  }

  private setupTypeWarnings() {
    const source = {
      load: (entityName: string) => this.attributeService.getJoinAttributes(entityName),
      retryOn$: this.attributeService.changes$
    };

    // An error of From or To is the one to fix first: the warning waits
    this.typeWarnings$ = combineLatest([linkJoinWarnings$(this.selectedNode, source), this.fromError$, this.toError$]).pipe(
      map(([messages, fromError, toError]) => fromError || toError ? [] : messages),
      takeUntil(this.destroy$)
    );
  }

  /** The ids of the messages that belong to an input, for aria-describedby; empty when there are none. */
  describedBy(...ids: (string | false | null | undefined | number)[]): string {
    return ids.filter(Boolean).join(' ');
  }

  private setupErrors() {
    this.entityError$ = this.attributeError$(AttributeData.Link.Entity);
    this.fromError$ = this.attributeError$(AttributeData.Link.From);
    this.toError$ = this.attributeError$(AttributeData.Link.To);
    this.aliasError$ = this.attributeError$(AttributeData.Link.Alias);
    this.typeError$ = this.attributeError$(AttributeData.Link.Type);
  }

  /** The first error of one attribute of the node; empty while it is valid or missing. */
  private attributeError$(attributeData: IAttributeData): Observable<string> {
    return this.selectedNode.attributes$.pipe(
      map(attributes => attributes.find(attribute => attribute.editorName === attributeData.EditorName)),
      distinctUntilChanged(),
      switchMap(attribute => attribute ? attribute.validationResult$.pipe(map(result => result.errors?.[0] ?? '')) : of('')),
      takeUntil(this.destroy$)
    );
  }

  private attributeValue$(attributeData: IAttributeData): Observable<string> {
    return this.selectedNode.attributes$.pipe(
      map(attributes => attributes.find(attribute => attribute.editorName === attributeData.EditorName)),
      distinctUntilChanged(),
      switchMap(attribute => attribute ? attribute.value$ : of('')),
      map(value => value ?? ''),
      takeUntil(this.destroy$)
    );
  }

  // ---- Committing the entity ----

  private currentValue(attributeData: IAttributeData): string {
    return this.getAttribute(attributeData, this.selectedNode)?.value$.value ?? '';
  }

  private currentName(): string {
    return this.currentValue(AttributeData.Link.Entity);
  }

  /**
   * The text of the Entity field becomes the entity of the link. From and To belonged to the entity before,
   * so they are cleared; a relationship pick (pickRelation) fills them instead.
   */
  commitEntityName(text: string | null) {
    const name = (text ?? '').trim();
    if (name.toLowerCase() === this.currentName().toLowerCase()) {
      // Only the case differs: the entity is the same, so From and To stay; the field shows the entity again
      this.entityNameFormControl.setValue(this.currentName(), { emitEvent: false });
      return;
    }

    this.updateAttribute(AttributeData.Link.Entity, this.selectedNode, name);
    this.relationMemory.forget(this.selectedNode);
    const cleared = this.clearJoinColumns();
    this.note$.next(cleared ? (name ? 'changed' : 'cleared') : null);
  }

  /** Takes the text of the field as the entity when the field is left. */
  onEntityBlur(event?: FocusEvent) {
    // The clear button is part of the field: focus moving between it and the input is not leaving the field
    const field = event?.currentTarget as HTMLElement | null;
    if (field?.contains(event.relatedTarget as Node | null)) {
      return;
    }

    this.entityErrorArmed = true;
    this.entityNameFormControl.markAsTouched();
    this.commitEntityName(this.entityNameFormControl.value);
  }

  /** The clear button, and the text being deleted: nothing left to wait for. */
  clearEntity() {
    this.entityNameFormControl.setValue('');
    this.commitEntityName('');
    this.focusField('link-entity-name');
  }

  /** The clear buttons of the fields: the button leaves with the value, so the focus goes back to the field. */
  clearField(control: FormControl<string | null>, inputId: string) {
    control.setValue('');
    this.focusField(inputId);
  }

  private focusField(inputId: string) {
    this.hostElement.querySelector<HTMLInputElement>('#' + inputId)?.focus();
  }

  pickEntity(entity: string) {
    this.entityNameFormControl.setValue(entity);
    this.commitEntityName(entity);
  }

  /** A real pick of a relationship: its entity, from and to are written together. */
  pickRelation(option: RelationOption) {
    this.entityNameFormControl.setValue(option.entity);
    this.updateAttribute(AttributeData.Link.Entity, this.selectedNode, option.entity);
    this.updateAttribute(AttributeData.Link.From, this.selectedNode, option.from);
    this.updateAttribute(AttributeData.Link.To, this.selectedNode, option.to);
    this.relationMemory.remember(this.selectedNode, option);
    this.note$.next('filled');
  }

  /** Puts From and To back to the relationship the user left; the entity stays. */
  restoreRelation(option: RelationOption) {
    this.updateAttribute(AttributeData.Link.From, this.selectedNode, option.from);
    this.updateAttribute(AttributeData.Link.To, this.selectedNode, option.to);
    this.note$.next('restored');
    // The button leaves with the broken card: the focus goes to the card, which says what happened
    this.focusField('link-join-status');
  }

  private clearJoinColumns(): boolean {
    let cleared = false;
    for (const column of [AttributeData.Link.From, AttributeData.Link.To]) {
      if (this.currentValue(column)) {
        this.updateAttribute(column, this.selectedNode, '');
        cleared = true;
      }
    }
    return cleared;
  }

  // There is no event of a pick in the autocomplete: typing and picking both change its value. Enter is read
  // before the autocomplete handles it, from the option it is about to select; a click goes through the option.
  private onEnterBeforeAutocomplete = (event: KeyboardEvent) => {
    const input = event.target;
    if (event.key !== 'Enter' || !(input instanceof HTMLInputElement) || input.id !== 'link-entity-name') {
      return;
    }

    const listId = input.getAttribute('aria-controls');
    const highlighted = listId ? document.getElementById(listId)?.querySelector<HTMLElement>('[data-highlighted][data-link-option]') : null;
    const key = highlighted?.getAttribute('data-link-option');
    this.entityErrorArmed = true;
    this.cdr.markForCheck();

    if (!key) {
      this.commitEntityName(this.entityNameFormControl.value);
    } else if (key.startsWith('entity:')) {
      this.commitEntityName(key.substring('entity:'.length));
    } else {
      const option = this.latestOptions.find(candidate => this.optionKey(candidate) === key);
      if (option) {
        this.pickRelation(option);
      }
    }
  };

  optionKey(option: RelationOption): string {
    return `${option.kind}:${option.relation.SchemaName}`;
  }

  // ---- Bindings and initial values ----

  private setupBindings() {
    // The node follows the field only when it is committed; here the field follows the node
    bindControlToAttribute(this.entityNameFormControl, this.selectedNode, AttributeData.Link.Entity, this.destroy$, {
      canWrite: () => false,
      changeDetector: this.cdr
    });

    // Emptying the field clears the entity at once (a typed name is applied on Enter or blur)
    this.entityNameFormControl.valueChanges.pipe(
      takeUntil(this.destroy$)
    ).subscribe(value => {
      this.entityErrorArmed = false;
      if (!value && this.currentName()) {
        this.commitEntityName('');
      }
    });

    bindControlToAttribute(this.fromAttributeFormControl, this.selectedNode, AttributeData.Link.From, this.destroy$, { changeDetector: this.cdr });
    bindControlToAttribute(this.toAttributeFormControl, this.selectedNode, AttributeData.Link.To, this.destroy$, { changeDetector: this.cdr });
    bindControlToAttribute(this.linkTypeFormControl, this.selectedNode, AttributeData.Link.Type, this.destroy$, { changeDetector: this.cdr });
    bindControlToAttribute(this.aliasFormControl, this.selectedNode, AttributeData.Link.Alias, this.destroy$, { changeDetector: this.cdr });

    // An edit of From or To is the user's own: what the card said about the last change is out of date
    for (const control of [this.fromAttributeFormControl, this.toAttributeFormControl]) {
      control.valueChanges.pipe(takeUntil(this.destroy$)).subscribe(() => this.note$.next(null));
    }

    this.bindCheckbox(this.intersectFormControl, AttributeData.Link.Intersect);
    this.bindCheckbox(this.visibleFormControl, AttributeData.Link.Visible);
  }

  private bindCheckbox(control: FormControl<boolean>, attributeData: IAttributeData) {
    bindControlToAttribute<boolean>(control, this.selectedNode, attributeData, this.destroy$, {
      fromModel: value => value === 'true',
      toModel: value => value.toString(),
      canWrite: () => control.dirty
    });
  }

  advancedSummary(): string {
    const on = [this.intersectFormControl.value && 'Intersect', this.visibleFormControl.value && 'Visible'].filter(Boolean);
    return on.length ? `${on.join(', ')} on` : 'Intersect, Visible';
  }

  private setupInitialValues() {
    // reset, not setValue: the controls must not stay dirty or touched after the previous node
    const text = (attributeData: IAttributeData) => this.currentValue(attributeData) || null;
    this.entityNameFormControl.reset(text(AttributeData.Link.Entity), { emitEvent: false });
    this.fromAttributeFormControl.reset(text(AttributeData.Link.From), { emitEvent: false });
    this.toAttributeFormControl.reset(text(AttributeData.Link.To), { emitEvent: false });
    this.linkTypeFormControl.reset(text(AttributeData.Link.Type), { emitEvent: false });
    this.aliasFormControl.reset(text(AttributeData.Link.Alias), { emitEvent: false });
    this.intersectFormControl.reset(this.currentValue(AttributeData.Link.Intersect) === 'true', { emitEvent: false });
    this.visibleFormControl.reset(this.currentValue(AttributeData.Link.Visible) === 'true', { emitEvent: false });

    this.advancedOpened = this.intersectFormControl.value || this.visibleFormControl.value;
  }

  ngOnDestroy() {
    this.hostElement?.removeEventListener('keydown', this.onEnterBeforeAutocomplete, true);
    this.destroy$.next();
    this.destroy$.complete();
  }
}
