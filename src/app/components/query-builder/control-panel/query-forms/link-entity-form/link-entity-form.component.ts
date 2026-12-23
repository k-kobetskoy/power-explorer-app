import { FloatFieldComponent } from '../../../../shared/float-field/float-field.component';
import { isFetchXmlTrue } from 'src/app/components/query-builder/models/fetch-xml-boolean';
import { ChangeDetectorRef, Component, DestroyRef, ElementRef, OnInit, OnDestroy, ChangeDetectionStrategy, ViewEncapsulation, inject, input } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, FormsModule, ReactiveFormsModule } from '@angular/forms';
import { Observable, combineLatest, BehaviorSubject, merge, of } from 'rxjs';
import { map, shareReplay, startWith, switchMap, distinctUntilChanged, tap } from 'rxjs/operators';
import { EntityModel } from 'src/app/models/incoming/environment/entity-model';
import { SessionStore } from 'src/app/services/session-store';
import { AttributeModel } from 'src/app/models/incoming/attrubute/attribute-model';
import { EntityEntityService } from '../../../services/entity-services/entity-entity.service';
import { AttributeEntityService } from '../../../services/entity-services/attribute-entity.service';
import { QueryNode } from '../../../models/query-node';
import { QueryNodeData } from '../../../models/constants/query-node-data';
import { AttributeData, IAttributeData } from '../../../models/constants/attribute-data';
import { NodeTreeService } from '../../../services/node-tree.service';
import { LinkEntityService } from '../../../services/entity-services/link-entity.service';
import { LinkEntityResponseModel } from 'src/app/models/incoming/link/link-entity-response-model';
import { CommonModule } from '@angular/common';
import { FormShellComponent } from '../shared/form-shell.component';
import { bindControlToAttribute } from '../helpers/attribute-binding';
import { EntityColumnsNote, columnListSourceOf, entityColumnsNote$ } from '../helpers/entity-columns-note';
import { MetadataSource, entityNameIsValid$, listOrEmpty$, parentEntityMetadata$, validEntityMetadata$ } from '../helpers/entity-metadata';
import { EmptyListReason, emptyListReason$ } from '../helpers/empty-list-reason';
import { entityNameCouldNotBeChecked$ } from '../helpers/entity-name-state';
import { ListSearch, SUGGESTION_LIMIT, listSearch$, suggestions$, warm$ } from '../helpers/suggestions';
import { returnFocusAfterQuestion } from '../helpers/clear-field';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideInfo, lucideLink2, lucideRotateCcw, lucideUnlink2 } from '@ng-icons/lucide';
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
import { resolveEntityName, highlightedOption } from '../helpers/entity-name';
import { FieldErrorComponent } from '../shared/field-error.component';
import { EntityColumnsNoteComponent } from '../shared/entity-columns-note.component';
import { EmptyEntitiesComponent } from '../shared/empty-entities.component';
import { FieldErrorsDirective } from '../shared/field-errors.directive';
import { FormErrors, FormErrorsFactory } from '../shared/form-errors';
import { UnplacedErrorsComponent } from '../shared/unplaced-errors.component';
import { linkJoinWarnings$ } from '../helpers/join-type-warnings';
import { QueryChecksService } from '../../../services/query-checks.service';
import { QueryStore } from '../../../store/query-store';
import { STATUS_ICONS } from '../../../../shared/status-icons';
import { LinkRelationMemory } from './link-relation-memory';
import {
  EntityListMode, JoinCard, JoinNote, NO_ENVIRONMENT_TEXT, PairDissolved, PrimaryKeyOf, RelationKind, RelationOption, RelationshipsUnavailable,
  defaultMode, describeJoin, distributeLimit, findMatch, nodeJoin, offeredRelation, parentNotCheckedText, relationOptions, relationshipsFailedText,
  rankRelations, relationshipsUnavailable, secondHalves, sortRelations, targetJoin
} from './link-join';
import { findTargetLink, isEmptyLink } from './link-pair';
import { UnparsedEditsService } from '../../../services/unparsed-edits.service';
import { BuilderUiEventsService } from '../../../services/builder-ui-events.service';
import { LinkTypeGroup, linkTypeGroups } from './link-type-groups';
import { LinkPlace, isFilteringLink, linkPlaceOf, pairTypeOf } from '../../../models/filtering-link';

/** The options of one kind in the Entity list. */
export interface RelationGroup {
  kind: RelationKind;
  options: RelationOption[];
}

/** The relationships a search shows: at most SUGGESTION_LIMIT, all kinds together. */
export interface FilteredRelations {
  oneToMany: RelationOption[];
  manyToOne: RelationOption[];
  manyToMany: RelationOption[];
  /** The target side of the N:N relationship the parent (an intersect link) belongs to. */
  secondHalves: RelationOption[];
  /** The groups that have options, in the order of the list. */
  groups: RelationGroup[];
}

/** What a link-entity node needs to say about the entity above it. */
const NO_RELATIONSHIPS: LinkEntityResponseModel = { OneToManyRelationships: [], ManyToOneRelationships: [], ManyToManyRelationships: [] };

@Component({
    imports: [
        FloatFieldComponent,
        AutocompleteFieldDirective,
        FieldErrorComponent,
        EntityColumnsNoteComponent,
        EmptyEntitiesComponent,
        FieldErrorsDirective,
        UnplacedErrorsComponent,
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
        FormShellComponent,
        FormsModule
    ],
    providers: [provideIcons({ lucideInfo, lucideLink2, lucideRotateCcw, lucideUnlink2, ...STATUS_ICONS })],
    selector: 'app-link-entity-form',
    templateUrl: './link-entity-form.component.html',
    changeDetection: ChangeDetectionStrategy.OnPush,
    encapsulation: ViewEncapsulation.None
})
export class LinkEntityFormComponent implements OnInit, OnDestroy {
  private entityService = inject(EntityEntityService);
  private linkEntityService = inject(LinkEntityService);
  private attributeService = inject(AttributeEntityService);
  private cdr = inject(ChangeDetectorRef);
  private destroyRef = inject(DestroyRef);
  private relationMemory = inject(LinkRelationMemory);
  private nodeTree = inject(NodeTreeService);
  private formErrors = inject(FormErrorsFactory);
  private checks = inject(QueryChecksService);
  private unparsedEdits = inject(UnparsedEditsService);
  private uiEvents = inject(BuilderUiEventsService);
  private session = inject(SessionStore);
  private store = inject(QueryStore);

  errors: FormErrors;

  readonly selectedNode = input.required<QueryNode>();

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
  /** What the last change did to an N:N pair; shown with the note, and gone with it. */
  private dissolved$ = new BehaviorSubject<PairDissolved | null>(null);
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
  columnsNote$: Observable<EntityColumnsNote | null>;
  parentName$: Observable<string>;
  parentIsValid$: Observable<boolean>;
  /** Why the Relationships list has nothing to show, and why All entities has none. */
  relationshipsUnavailable$: Observable<RelationshipsUnavailable>;
  entitiesEmptyReason$: Observable<EmptyListReason>;
  readonly noEnvironmentText = NO_ENVIRONMENT_TEXT;
  readonly parentNotCheckedText = parentNotCheckedText('relationships');
  readonly relationshipsFailedText = relationshipsFailedText;
  entityName$: Observable<string>;
  fromError$: Observable<string>;
  toError$: Observable<string>;
  /** What the form says about a link that only filters the parent rows (no columns); empty for any other link. */
  filtersOnlyNote$: Observable<string>;
  /** The element above the link. It decides which link types the list offers. */
  linkPlace$: Observable<LinkPlace | null>;
  linkTypeGroups$: Observable<LinkTypeGroup[]>;

  // One spinner per list: a list that is cached, or loaded for another form, does not turn it off
  readonly isLoadingLinkEntities$ = new BehaviorSubject<boolean>(false);
  readonly isLoadingEntities$ = new BehaviorSubject<boolean>(false);
  readonly isLoadingFromAttributes$ = new BehaviorSubject<boolean>(false);
  readonly isLoadingToAttributes$ = new BehaviorSubject<boolean>(false);
  private readonly relationshipsFailed$ = new BehaviorSubject<boolean>(false);

  private latestOptions: RelationOption[] = [];

  /**
   * The text of an option in the Entity field: the entity of a relationship, or the entity itself. An N:N option
   * on the intersect link of its pair is the intersect entity: that link changes to another pair.
   */
  readonly itemToString = (value: string | RelationOption | null): string => {
    if (typeof value === 'string') {
      return value;
    }
    return value?.kind === 'N:N' && this.currentJunctionOption() ? value.junction!.entity : value?.entity ?? '';
  };

  constructor() {
      const host = inject<ElementRef<HTMLElement>>(ElementRef);

      // Capture phase: the autocomplete selects the highlighted option on Enter, then closes and forgets it
      this.hostElement = host.nativeElement;
      this.hostElement.addEventListener('keydown', this.onEnterBeforeAutocomplete, true);
    }

  private hostElement: HTMLElement;

  ngOnInit() {
    // First: the lists below start from the text the fields hold
    this.setupBindings();
    this.setupErrors();
    // setupErrors may have opened it already, for an error inside the block
    this.advancedOpened = this.advancedOpened || !!this.intersectFormControl.value || !!this.visibleFormControl.value;

    this.setupRelationships();
    this.setupEntityAutocomplete();
    this.setupFromAttributeAutocomplete();
    this.setupToAttributeAutocomplete();
    this.setupCard();
    this.setupTypeWarnings();
    this.columnsNote$ = entityColumnsNote$(
      this.selectedNode().id, this.store, this.checks.entityName$(this.selectedNode().id), columnListSourceOf(this.attributeService));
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
    combineLatest([this.parentIsValid$, this.latestOptions$]).pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe(([parentIsValid, options]) => {
      if (!this.modeChosen) {
        const match = findMatch(options, this.currentName(), this.currentValue(AttributeData.Link.From), this.currentValue(AttributeData.Link.To));
        const remembered = offeredRelation(options, this.relationMemory.get(this.selectedNode()), this.currentName());
        this.mode$.next(defaultMode(parentIsValid, this.currentName(), match, remembered));
      }
    });
  }

  private latestOptions$: Observable<RelationOption[]>;

  // The parent changes when a link is put above this node (an N:N pair), so every stream follows it
  private parentEntity$(): Observable<QueryNode | null> {
    return this.selectedNode().parentEntity$();
  }

  private parentValidity$(): Observable<boolean> {
    return this.parentEntity$().pipe(switchMap(parent => entityNameIsValid$(this.checks, parent?.id)), distinctUntilChanged());
  }

  private linkEntitiesSource(loading$?: BehaviorSubject<boolean>, failed$?: BehaviorSubject<boolean>): MetadataSource<LinkEntityResponseModel> {
    return {
      load: (entityName, loading) => this.linkEntityService.getLinkEntities(entityName, loading),
      empty: NO_RELATIONSHIPS,
      loading$,
      failed$,
      retryOn$: this.linkEntityService.changes$
    };
  }

  /** The primary key of every entity of the environment: the join columns of an N:N pair. */
  private primaryKeys$(): Observable<PrimaryKeyOf> {
    return listOrEmpty$(() => this.entityService.getEntities(), {
      empty: [] as EntityModel[],
      retryOn$: this.entityService.changes$
    }, 'of entities').pipe(
      map(entities => {
        const keys = new Map((entities ?? []).map(entity => [entity.logicalName.toLowerCase(), entity.primaryIdAttribute] as const));
        return (entityName: string) => keys.get((entityName ?? '').toLowerCase()) || undefined;
      }),
      shareReplay({ bufferSize: 1, refCount: true })
    );
  }

  /** The values a node holds for the three attributes of its join, as they change. */
  private joinOf$(node: QueryNode) {
    const value$ = (attributeData: IAttributeData) => node.attributes$.pipe(
      map(attributes => attributes.find(attribute => attribute.editorName === attributeData.EditorName)),
      distinctUntilChanged(),
      switchMap(attribute => attribute ? attribute.value$ : of('')),
      map(value => value ?? '')
    );
    return combineLatest([value$(AttributeData.Link.Entity), value$(AttributeData.Link.From), value$(AttributeData.Link.To)]).pipe(
      map(([entity, from, to]) => ({ entity, from, to }))
    );
  }

  /** When the parent is the intersect link of an N:N pair of its own parent: the other half of that pair. */
  private secondHalves$(primaryKeys$: Observable<PrimaryKeyOf>): Observable<RelationOption[]> {
    return this.parentEntity$().pipe(
      switchMap(parent => parent?.tagName !== QueryNodeData.Link.TagName ? of([] as RelationOption[]) : parent.parentEntity$().pipe(
        switchMap(grandparent => !grandparent ? of([] as RelationOption[]) : combineLatest([
          parentEntityMetadata$<LinkEntityResponseModel>(this.checks, grandparent.id, this.linkEntitiesSource()),
          primaryKeys$,
          this.joinOf$(parent)
        ]).pipe(
          map(([linkEntities, keyOf, intersect]) => secondHalves(relationOptions(linkEntities, keyOf).manyToMany, intersect))
        ))
      ))
    );
  }

  // ---- Relationships ----

  private setupRelationships() {
    const primaryKeys$ = this.primaryKeys$();

    this.linkEntities$ = this.parentEntity$().pipe(
      switchMap(parent => parentEntityMetadata$<LinkEntityResponseModel>(this.checks, parent?.id, this.linkEntitiesSource(this.isLoadingLinkEntities$, this.relationshipsFailed$))),
      takeUntilDestroyed(this.destroyRef)
    );

    const relations$ = combineLatest([this.linkEntities$, primaryKeys$, this.secondHalves$(primaryKeys$)]).pipe(
      map(([linkEntities, keyOf, halves]) => ({ ...relationOptions(linkEntities, keyOf), secondHalves: halves })),
      shareReplay({ bufferSize: 1, refCount: true })
    );

    this.latestOptions$ = relations$.pipe(
      map(({ oneToMany, manyToOne, manyToMany, secondHalves }) => {
        // The second halves come first: under an intersect link they are the better reading of a join that fits both
        this.latestOptions = [...secondHalves, ...oneToMany, ...manyToOne, ...manyToMany];
        return this.latestOptions;
      })
    );

    this.parentName$ = this.parentEntity$().pipe(
      switchMap(parent => parent ? parent.attributes$.pipe(
        map(attributes => attributes.find(attribute => attribute.editorName === AttributeData.Entity.Name.EditorName)),
        distinctUntilChanged(),
        switchMap(attribute => attribute ? attribute.value$ : of(''))
      ) : of('')),
      distinctUntilChanged(),
      takeUntilDestroyed(this.destroyRef)
    );

    // Sorted once when the relationships arrive; latestOptions above keeps the order they came in
    const sortedRelations$ = relations$.pipe(map(relations => ({
      oneToMany: sortRelations(relations.oneToMany),
      manyToOne: sortRelations(relations.manyToOne),
      manyToMany: sortRelations(relations.manyToMany),
      secondHalves: sortRelations(relations.secondHalves)
    })));

    this.filteredRelations$ = warm$(combineLatest([
      listSearch$(this.entityNameFormControl),
      sortedRelations$,
    ]).pipe(
      map(([search, relations]) => this.filterRelations(search, relations))
    ), this.destroyRef);

    this.parentIsValid$ = this.parentValidity$().pipe(takeUntilDestroyed(this.destroyRef));
    this.entityName$ = this.attributeValue$(AttributeData.Link.Entity);

    this.followDefaultMode();
  }

  /** The latest list of entities of the environment: a snapshot for matching typed names. */
  private knownEntities: EntityModel[] = [];
  /** The environment the list above came from: after a switch the old list stays until the new one arrives. */
  private knownEntitiesEnvironment: string | null = null;
  private readonly entitiesFailed$ = new BehaviorSubject<boolean>(false);

  private setupEntityAutocomplete() {
    const entities$ = listOrEmpty$(() => this.entityService.getEntities(this.isLoadingEntities$), {
      empty: [] as EntityModel[],
      loading$: this.isLoadingEntities$,
      failed$: this.entitiesFailed$,
      retryOn$: this.entityService.changes$
    }, 'of entities').pipe(tap(entities => {
      this.knownEntities = entities ?? [];
      this.knownEntitiesEnvironment = this.session.environment?.url ?? null;
    }));

    this.filteredEntities$ = warm$(suggestions$(this.entityNameFormControl, entities$), this.destroyRef);
  }

  private setupFromAttributeAutocomplete() {
    // Only for a valid name: a name being typed is not looked up
    const attributes$ = validEntityMetadata$(this.checks, this.selectedNode().id, this.joinAttributes(this.isLoadingFromAttributes$));

    this.filteredFromAttributes$ = warm$(suggestions$(this.fromAttributeFormControl, attributes$), this.destroyRef);
  }

  private setupToAttributeAutocomplete() {
    const attributes$ = this.parentEntity$().pipe(
      switchMap(parent => parentEntityMetadata$(this.checks, parent?.id, this.joinAttributes(this.isLoadingToAttributes$))));

    this.filteredToAttributes$ = warm$(suggestions$(this.toAttributeFormControl, attributes$), this.destroyRef);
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

  // The matching relationships, at most SUGGESTION_LIMIT for all kinds together. A field the user has not typed in
  // lists all relationships, the one of the node first in its kind.
  private filterRelations(search: ListSearch, relations: { oneToMany: RelationOption[]; manyToOne: RelationOption[]; manyToMany: RelationOption[]; secondHalves: RelationOption[] }): FilteredRelations {
    const text = search.text.toLowerCase();
    const chosenFirst = (options: RelationOption[]) => {
      const chosen = options.filter(option => this.isChosen(option));
      return chosen.length ? [...chosen, ...options.filter(option => !chosen.includes(option))] : options;
    };

    const found = [relations.secondHalves, relations.oneToMany, relations.manyToOne, relations.manyToMany]
      .map(options => search.typing ? rankRelations(options, text) : chosenFirst(options));
    // Each kind gets an equal share of the limit, plus what the others leave free
    const [halves, oneToMany, manyToOne, manyToMany] = distributeLimit(found.map(options => options.length), SUGGESTION_LIMIT)
      .map((count, index) => found[index].slice(0, count));

    const kinds: RelationKind[] = ['N:N half', '1:N', 'N:1', 'N:N'];
    return {
      oneToMany, manyToOne, manyToMany, secondHalves: halves,
      groups: [halves, oneToMany, manyToOne, manyToMany]
        .map((options, index) => ({ kind: kinds[index], options }))
        .filter(group => group.options.length)
    };
  }

  /** The title of a group of the Entity list. */
  groupLabel(group: RelationGroup, parentName: string): string {
    switch (group.kind) {
      case '1:N': return `1:N · entities that look up ${parentName}`;
      case 'N:1': return `N:1 · entities ${parentName} looks up`;
      case 'N:N': return `N:N · entities linked to ${parentName} through a table`;
      default: return `N:N · entities linked to ${group.options[0].relation.ReferencedEntityName} through ${parentName}`;
    }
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

    const hasEnvironment$ = this.session.environment$.pipe(map(environment => !!environment), distinctUntilChanged());
    const parentCouldNotCheck$ = this.parentEntity$().pipe(switchMap(parent => entityNameCouldNotBeChecked$(this.checks, parent)), distinctUntilChanged());

    this.relationshipsUnavailable$ = combineLatest([
      hasEnvironment$, parentCouldNotCheck$, this.parentIsValid$, this.isLoadingLinkEntities$, this.relationshipsFailed$
    ]).pipe(
      map(([hasEnvironment, parentCouldNotCheck, parentIsValid, loading, failed]) =>
        relationshipsUnavailable({ hasEnvironment, parentCouldNotCheck, parentIsValid, loading, failed })),
      distinctUntilChanged()
    );
    this.entitiesEmptyReason$ = emptyListReason$(hasEnvironment$, this.isLoadingEntities$, this.entitiesFailed$);

    this.card$ = combineLatest([
      this.mode$, this.parentName$, this.parentIsValid$, this.isLoadingLinkEntities$, name$, from$, to$,
      // Before the relationships arrive the card already says that they are loading
      this.latestOptions$.pipe(startWith([] as RelationOption[])), this.note$, this.dissolved$,
      // The link to the target under an intersect link is a node of its own: the card follows the tree
      this.nodeTree.treeChanged$.pipe(startWith(undefined)),
      hasEnvironment$, parentCouldNotCheck$, this.relationshipsFailed$
    ]).pipe(
      // From and To that match a relationship make it the remembered one, whichever way they got there
      tap(([, , , , name, from, to, options]) => {
        const match = findMatch(options, name, from, to);
        if (match) {
          this.relationMemory.remember(this.selectedNode(), match);
        }
      }),
      map(([mode, parentName, parentIsValid, loading, name, from, to, options, note, dissolved, , hasEnvironment, parentCouldNotCheck, relationshipsFailed]) => {
        const match = findMatch(options, name, from, to);
        const targetLinkPresent = match?.kind === 'N:N' ? !!findTargetLink(this.selectedNode(), match) : undefined;
        // Relationships that are listed came from an environment, even while the session has just lost it
        return describeJoin({ mode, parentName, parentIsValid, loading, hasEnvironment: hasEnvironment || options.length > 0, parentCouldNotCheck, relationshipsFailed,
          name, from, to, options, note, dissolved, targetLinkPresent, remembered: this.relationMemory.get(this.selectedNode()) });
      }),
      takeUntilDestroyed(this.destroyRef)
    );
  }

  private setupTypeWarnings() {
    const source = {
      load: (entityName: string) => this.attributeService.getJoinAttributes(entityName),
      retryOn$: this.attributeService.changes$
    };

    // An error of From or To is the one to fix first: the warning waits
    this.typeWarnings$ = combineLatest([linkJoinWarnings$(this.checks.checks$, this.selectedNode().id, source), this.fromError$, this.toError$]).pipe(
      map(([messages, fromError, toError]) => fromError || toError ? [] : messages),
      takeUntilDestroyed(this.destroyRef)
    );
  }

  /** The ids of the messages that belong to an input, for aria-describedby; empty when there are none. */
  describedBy(...ids: (string | false | null | undefined | number)[]): string {
    return ids.filter(Boolean).join(' ');
  }

  private setupErrors() {
    this.errors = this.formErrors.create(this.selectedNode().id, {
      [AttributeData.Link.Entity.EditorName]: 'afterLeave',
      [AttributeData.Link.From.EditorName]: 'immediately',
      [AttributeData.Link.To.EditorName]: 'immediately',
      [AttributeData.Link.Type.EditorName]: 'immediately',
      [AttributeData.Link.Alias.EditorName]: 'immediately',
      [AttributeData.Link.Intersect.EditorName]: 'immediately',
      [AttributeData.Link.Visible.EditorName]: 'immediately'
    }, this.destroyRef);
    this.fromError$ = this.errors.field(AttributeData.Link.From.EditorName).message$;
    this.toError$ = this.errors.field(AttributeData.Link.To.EditorName).message$;
    this.setupLinkTypeList();

    // An error in the Advanced block must not stay closed behind it
    merge(this.errors.field(AttributeData.Link.Intersect.EditorName).message$, this.errors.field(AttributeData.Link.Visible.EditorName).message$)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(message => {
        if (message && !this.advancedOpened) {
          this.advancedOpened = true;
          this.cdr.markForCheck();
        }
      });
  }

  private setupLinkTypeList() {
    const node = this.selectedNode();
    // The parent and the type of the parent change without this node changing: the tree reports both
    const nodeChanged$ = merge(node.attributes$, this.nodeTree.treeChanged$).pipe(startWith(null));

    this.linkPlace$ = nodeChanged$.pipe(map(() => linkPlaceOf(node)), distinctUntilChanged());
    this.linkTypeGroups$ = combineLatest([this.linkPlace$, this.attributeValue$(AttributeData.Link.Type)]).pipe(
      map(([place, type]) => linkTypeGroups(place, type.trim()))
    );

    this.filtersOnlyNote$ = combineLatest([nodeChanged$, this.errors.field(AttributeData.Link.Type.EditorName).message$]).pipe(
      map(([, error]) => error ? '' : this.filtersOnlyNote(node)),
      distinctUntilChanged()
    );
  }

  private filtersOnlyNote(node: QueryNode): string {
    const type = this.currentValue(AttributeData.Link.Type).trim().toLowerCase();
    if (!isFilteringLink(node) && !['exists', 'in'].includes(type)) return '';

    const pair = !type && isFilteringLink(node) ? pairTypeOf(node) : null;
    const note = 'Returns no columns of this table, only filters the parent rows';
    return pair ? `${note}. Link type of this N:N pair: ${pair.type}, set on ${pair.entity}` : note;
  }

  private attributeValue$(attributeData: IAttributeData): Observable<string> {
    return this.selectedNode().attributes$.pipe(
      map(attributes => attributes.find(attribute => attribute.editorName === attributeData.EditorName)),
      distinctUntilChanged(),
      switchMap(attribute => attribute ? attribute.value$ : of('')),
      map(value => value ?? ''),
      takeUntilDestroyed(this.destroyRef)
    );
  }

  // ---- Committing the entity ----

  private currentValue(attributeData: IAttributeData): string {
    return this.selectedNode().findAttribute(attributeData.EditorName)?.value$.value ?? '';
  }

  private currentName(): string {
    return this.currentValue(AttributeData.Link.Entity);
  }

  /** The list can call a typed name wrong only when it is the loaded list of the active environment. */
  private entityListIsReliable(): boolean {
    const environment = this.session.environment?.url;
    return !!environment && this.knownEntitiesEnvironment === environment && this.knownEntities.length > 0
      && !this.isLoadingEntities$.value && !this.entitiesFailed$.value;
  }

  /**
   * The text of the Entity field becomes the entity of the link, when it names an entity. A text that does not
   * (a search of the relationships) changes nothing: the field shows the entity of the link again, or, with
   * `keepRejectedText`, keeps the text. From and To belonged to the entity before, so they are cleared;
   * a relationship pick (pickRelation) fills them instead.
   */
  commitEntityName(text: string | null, keepRejectedText = false) {
    const name = resolveEntityName(text, this.knownEntities);
    const current = this.currentName();
    if (name === current) {
      // Nothing changed: the field shows the entity again (the typed text may have had spaces around it)
      this.entityNameFormControl.setValue(current, { emitEvent: false });
      return;
    }
    if (name && this.entityListIsReliable() && !this.knownEntities.some(entity => entity.logicalName === name)) {
      if (!keepRejectedText) {
        this.entityNameFormControl.setValue(current);
      }
      return;
    }
    if (name.toLowerCase() === current.toLowerCase()) {
      // Only the case differs: the entity is the same, so From and To (and the remembered relation) stay,
      // but the name is sent as typed or picked, so it is written
      this.selectedNode().setAttribute(AttributeData.Link.Entity, name);
      return;
    }

    // The pair is read before From and To go; the name is written after them, so no relationship
    // of the new entity that happens to use the same columns is remembered
    const dissolved = this.dissolvePair();
    if (dissolved) {
      this.relationMemory.forget(this.selectedNode());
    }
    const cleared = this.clearJoinColumns();
    this.selectedNode().setAttribute(AttributeData.Link.Entity, name);

    // Back to the entity of the remembered relationship: the card offers Restore instead of the note
    const returned = !!offeredRelation(this.latestOptions, this.relationMemory.get(this.selectedNode()), name);
    this.setNote(!returned && (cleared || dissolved) ? (name ? 'changed' : 'cleared') : null, dissolved);
  }

  private setNote(note: JoinNote, dissolved: PairDissolved | null = null) {
    this.dissolved$.next(dissolved);
    this.note$.next(note);
  }

  /** Takes the text of the field as the entity when the field is left. */
  onEntityBlur(event?: FocusEvent) {
    // The clear button is part of the field: focus moving between it and the input is not leaving the field
    const field = event?.currentTarget as HTMLElement | null;
    if (field?.contains(event?.relatedTarget as Node | null)) {
      return;
    }

    this.commitEntityName(this.entityNameFormControl.value);
    this.errors.field(AttributeData.Link.Entity.EditorName).leave(event);
  }

  /** The clear button, and the text being deleted: nothing left to wait for. */
  clearEntity() {
    returnFocusAfterQuestion('link-entity-name', () => this.unparsedEdits.run(() => {
      this.entityNameFormControl.setValue('');
      this.commitEntityName('');
    }));
    this.focusFieldUnlessAsked('link-entity-name');
  }

  /** The clear buttons of the fields: the button leaves with the value, so the focus goes back to the field. */
  clearField(control: FormControl<string | null>, inputId: string) {
    returnFocusAfterQuestion(inputId, () => control.setValue(''));
    this.focusFieldUnlessAsked(inputId);
  }

  private focusFieldUnlessAsked(inputId: string) {
    if (!this.unparsedEdits.asking) {
      this.focusField(inputId);
    }
  }

  private focusField(inputId: string) {
    this.hostElement.querySelector<HTMLInputElement>('#' + inputId)?.focus();
  }

  pickEntity(entity: string) {
    this.unparsedEdits.run(() => {
      this.entityNameFormControl.setValue(entity);
      this.commitEntityName(entity);
    });
  }

  /** A real pick of a relationship: its entity, from and to are written together. */
  pickRelation(option: RelationOption) {
    this.unparsedEdits.run(() => {
      if (option.kind === 'N:N') {
        this.pickManyToMany(option);
        return;
      }

      // Before anything is overwritten: the pair this link was the intersect link of is read from it
      const dissolved = this.dissolvePair();
      this.entityNameFormControl.setValue(option.entity);
      this.selectedNode().setAttribute(AttributeData.Link.Entity, option.entity);
      this.selectedNode().setAttribute(AttributeData.Link.From, option.from);
      this.selectedNode().setAttribute(AttributeData.Link.To, option.to);
      this.relationMemory.remember(this.selectedNode(), option);
      this.setNote('filled', dissolved);
    });
  }

  /** The N:N option this link is the intersect link of, as its values or, once they were edited, its memory say. */
  private currentJunctionOption(): RelationOption | null {
    const manyToMany = this.latestOptions.filter(option => option.kind === 'N:N');
    const remembered = this.relationMemory.get(this.selectedNode());
    return findMatch(manyToMany, this.currentName(), this.currentValue(AttributeData.Link.From), this.currentValue(AttributeData.Link.To))
      ?? (remembered?.kind === 'N:N' && nodeJoin(remembered).entity.toLowerCase() === this.currentName().toLowerCase() ? remembered : null);
  }

  /**
   * A link that is the intersect link of an N:N pair stops being one: Intersect is cleared and the link to the
   * target under it goes when it is empty. A link with anything in it is never removed.
   */
  private dissolvePair(): PairDissolved | null {
    const node = this.selectedNode();
    const pair = this.currentJunctionOption();
    if (!pair) {
      return null;
    }

    this.clearAttribute(node, AttributeData.Link.Intersect);
    const targetLink = findTargetLink(node, pair);
    const removedEmptyLink = !!targetLink && isEmptyLink(targetLink);
    if (removedEmptyLink) {
      this.nodeTree.removeNode(targetLink);
    }

    return { target: pair.entity, removedEmptyLink, keptLink: !!targetLink && !removedEmptyLink };
  }

  private clearAttribute(node: QueryNode, attributeData: IAttributeData) {
    if (node.findAttribute(attributeData.EditorName)) {
      node.removeAttribute(attributeData.EditorName);
    }
  }

  /**
   * N:N: this link becomes the target and an intersect link goes above it, so what hangs under the link
   * (attributes, filters, links, alias) stays where it is. A link that is already the intersect link of a pair
   * changes to the new pair instead, and the link to the target under it follows.
   */
  private pickManyToMany(option: RelationOption) {
    const node = this.selectedNode();
    const previous = this.currentJunctionOption();
    if (previous) {
      this.changePair(node, previous, option);
      return;
    }

    const linkType = this.currentValue(AttributeData.Link.Type);
    const junction = option.junction!;
    const intersectLink = this.nodeTree.insertLinkAbove(node, [
      [AttributeData.Link.Entity, junction.entity],
      [AttributeData.Link.From, junction.from],
      [AttributeData.Link.To, junction.to],
      [AttributeData.Link.Intersect, 'true'],
      ...(linkType ? [[AttributeData.Link.Type, linkType] as [IAttributeData, string]] : [])
    ]);

    // The link type and Intersect belong to the intersect link now; only outer goes on to the target
    this.clearAttribute(node, AttributeData.Link.Intersect);
    if (linkType !== 'outer') {
      this.clearAttribute(node, AttributeData.Link.Type);
    }

    this.entityNameFormControl.setValue(option.entity);
    node.setAttribute(AttributeData.Link.Entity, option.entity);
    node.setAttribute(AttributeData.Link.From, option.from);
    node.setAttribute(AttributeData.Link.To, option.to);
    this.relationMemory.remember(intersectLink, option);
    this.relationMemory.remember(node, { ...option, kind: 'N:N half' });
    this.setNote('filled');
  }

  private changePair(intersectLink: QueryNode, previous: RelationOption, option: RelationOption) {
    const targetLink = findTargetLink(intersectLink, previous);
    const junction = option.junction!;

    this.entityNameFormControl.setValue(junction.entity);
    intersectLink.setAttribute(AttributeData.Link.Entity, junction.entity);
    intersectLink.setAttribute(AttributeData.Link.From, junction.from);
    intersectLink.setAttribute(AttributeData.Link.To, junction.to);
    intersectLink.setAttribute(AttributeData.Link.Intersect, 'true');
    this.relationMemory.remember(intersectLink, option);

    if (!targetLink) {
      this.addTargetLink(option);
      return;
    }

    const target = targetJoin(option);
    targetLink.setAttribute(AttributeData.Link.Entity, target.entity);
    targetLink.setAttribute(AttributeData.Link.From, target.from);
    targetLink.setAttribute(AttributeData.Link.To, target.to);
    this.relationMemory.remember(targetLink, { ...option, kind: 'N:N half' });
    this.nodeTree.selectedNode$ = targetLink;
  }

  /** Adds the link to the target of an N:N option under this intersect link and selects it. */
  addTargetLink(option: RelationOption) {
    this.unparsedEdits.run(() => {
      const node = this.selectedNode();
      const target = targetJoin(option);
      const targetLink = this.nodeTree.addNode(QueryNodeData.Link.NodeName, node);

      targetLink.setAttribute(AttributeData.Link.Entity, target.entity);
      targetLink.setAttribute(AttributeData.Link.From, target.from);
      targetLink.setAttribute(AttributeData.Link.To, target.to);
      // A parent row without a pair stays in the result only when the link under it is outer too
      if (this.currentValue(AttributeData.Link.Type) === 'outer') {
        targetLink.setAttribute(AttributeData.Link.Type, 'outer');
      }
      this.relationMemory.remember(targetLink, { ...option, kind: 'N:N half' });
      this.uiEvents.requestFormFocus('first-empty');
    });
  }

  /** Puts From and To back to the relationship the user left; the entity stays. */
  restoreRelation(option: RelationOption) {
    this.unparsedEdits.run(() => {
      const join = nodeJoin(option);
      this.selectedNode().setAttribute(AttributeData.Link.From, join.from);
      this.selectedNode().setAttribute(AttributeData.Link.To, join.to);
      this.setNote('restored');
    });
    // The button leaves with the broken card: the focus goes to the card, which says what happened
    this.focusField('link-join-status');
  }

  private clearJoinColumns(): boolean {
    let cleared = false;
    for (const column of [AttributeData.Link.From, AttributeData.Link.To]) {
      if (this.currentValue(column)) {
        this.selectedNode().setAttribute(column, '');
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

    const key = highlightedOption(input, 'data-link-option');
    this.errors.field(AttributeData.Link.Entity.EditorName).enter();

    if (!key) {
      const text = this.entityNameFormControl.value;
      this.unparsedEdits.run(() => this.commitEntityName(text, true));
    } else if (key.startsWith('entity:')) {
      const name = key.substring('entity:'.length);
      this.unparsedEdits.run(() => this.commitEntityName(name));
    } else {
      const option = this.latestOptions.find(candidate => this.optionKey(candidate) === key);
      if (option) {
        this.pickRelation(option);
      }
    }
  };

  /** Unique within the list: the two directions of an N:N relationship of an entity with itself share the schema name. */
  optionKey(option: RelationOption): string {
    return option.junction ? `${option.kind}:${option.relation.SchemaName}:${option.junction.from}` : `${option.kind}:${option.relation.SchemaName}`;
  }

  // ---- Bindings and initial values ----

  private setupBindings() {
    // The node follows the field only when it is committed; here the field follows the node
    const selectedNode = this.selectedNode();
    // Before every subscriber of the controls: the question comes with the first change of a control
    this.unparsedEdits.guardControls(
      this.entityNameFormControl, this.fromAttributeFormControl, this.toAttributeFormControl, this.linkTypeFormControl,
      this.aliasFormControl, this.intersectFormControl, this.visibleFormControl);

    bindControlToAttribute(this.entityNameFormControl, selectedNode, AttributeData.Link.Entity, this.destroyRef, {
      canWrite: () => false,
      changeDetector: this.cdr
    });

    // Emptying the field clears the entity at once (a typed name is applied on Enter or blur)
    this.entityNameFormControl.valueChanges.pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe(value => {
      this.errors.field(AttributeData.Link.Entity.EditorName).typing();
      if (!value && this.currentName()) {
        this.commitEntityName('');
      }
    });

    bindControlToAttribute(this.fromAttributeFormControl, selectedNode, AttributeData.Link.From, this.destroyRef, { changeDetector: this.cdr });
    bindControlToAttribute(this.toAttributeFormControl, selectedNode, AttributeData.Link.To, this.destroyRef, { changeDetector: this.cdr });
    bindControlToAttribute(this.linkTypeFormControl, selectedNode, AttributeData.Link.Type, this.destroyRef, { changeDetector: this.cdr });
    bindControlToAttribute(this.aliasFormControl, selectedNode, AttributeData.Link.Alias, this.destroyRef, { changeDetector: this.cdr });

    // An edit of From or To is the user's own: what the card said about the last change is out of date
    for (const control of [this.fromAttributeFormControl, this.toAttributeFormControl]) {
      control.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.setNote(null));
    }

    this.bindCheckbox(this.intersectFormControl, AttributeData.Link.Intersect);
    this.bindCheckbox(this.visibleFormControl, AttributeData.Link.Visible);
  }

  private bindCheckbox(control: FormControl<boolean | null>, attributeData: IAttributeData) {
    bindControlToAttribute<boolean>(control, this.selectedNode(), attributeData, this.destroyRef, {
      fromModel: value => isFetchXmlTrue(value),
      toModel: value => value.toString(),
      canWrite: () => control.dirty
    });
  }

  advancedSummary(): string {
    const on = [this.intersectFormControl.value && 'Intersect', this.visibleFormControl.value && 'Visible'].filter(Boolean);
    return on.length ? `${on.join(', ')} on` : 'Intersect, Visible';
  }

  ngOnDestroy() {
    this.hostElement?.removeEventListener('keydown', this.onEnterBeforeAutocomplete, true);
  }
}
