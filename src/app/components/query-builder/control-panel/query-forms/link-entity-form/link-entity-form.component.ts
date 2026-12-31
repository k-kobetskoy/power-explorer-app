import { FloatFieldComponent } from '../../../../shared/float-field/float-field.component';
import { isFetchXmlTrue } from 'src/app/components/query-builder/models/fetch-xml-boolean';
import { ChangeDetectorRef, Component, DestroyRef, ElementRef, OnInit, OnDestroy, ChangeDetectionStrategy, ViewEncapsulation, inject, input, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, FormsModule, ReactiveFormsModule } from '@angular/forms';
import { Observable, combineLatest, BehaviorSubject, merge, of } from 'rxjs';
import { map, shareReplay, startWith, switchMap, distinctUntilChanged, tap } from 'rxjs/operators';
import { EntityModel } from 'src/app/models/incoming/environment/entity-model';
import { SessionStore } from 'src/app/services/session-store';
import { AttributeModel } from 'src/app/models/incoming/attrubute/attribute-model';
import { EntityEntityService } from '../../../services/entity-services/entity-entity.service';
import { AttributeEntityService } from '../../../services/entity-services/attribute-entity.service';
import { AttributeData, IAttributeData } from '../../../models/constants/attribute-data';
import { LinkEntityService } from '../../../services/entity-services/link-entity.service';
import { LinkEntityResponseModel } from 'src/app/models/incoming/link/link-entity-response-model';
import { CommonModule } from '@angular/common';
import { FormShellComponent } from '../shared/form-shell.component';
import { ColumnsEntryComponent } from '../column-picker/columns-entry.component';
import { nodeOf } from '../../../core/command';
import * as linkCommands from '../../../core/link-commands';
import { isFilteringLink, linkPlaceOf, pairTypeOf } from '../../../core/link-place';
import { ModelNode, attributeValue } from '../../../core/model-node';
import { TreeIndex, indexOf } from '../../../core/tree-index';
import { NodeBinding } from '../helpers/node-binding';
import { EntityColumnsNote, columnListSourceOf, entityColumnsNote$ } from '../helpers/entity-columns-note';
import { MetadataSource, entityNameIsValid$, listOrEmpty$, parentEntityMetadata$, validEntityMetadata$ } from '../helpers/entity-metadata';
import { EmptyListReason, columnsSignInText$, emptyListReason$, waitsForSignIn$ } from '../helpers/empty-list-reason';
import { SignInState } from 'src/app/tabs/sign-in-state';
import { entityNameCouldNotBeChecked$ } from '../helpers/entity-name-state';
import { ListSearch, SUGGESTION_LIMIT, filteredSuggestions$, listSearchWithCurrent$, warm$ } from '../helpers/suggestions';
import { ListFilterEmptyPipe } from '../../../list-filter/list-filter-empty.pipe';
import { ListFilterFooterComponent } from '../../../list-filter/list-filter-footer.component';
import { TABLE_NAME, columnsFilter$ } from '../../../list-filter/list-filter-lists';
import { ListFilterState, ListFilterView } from '../../../models/list-filter';
import { ListFilterService } from '../../../services/list-filter.service';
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
import { resolveEntityName, highlightedOption, namesEntity } from '../helpers/entity-name';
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
  EntityListMode, JoinCard, JoinColumns, JoinNote, NO_ENVIRONMENT_TEXT, PairDissolved, PrimaryKeyOf, RelationKind, RelationOption,
  RelationshipsUnavailable, defaultMode, describeJoin, distributeLimit, findMatch, nodeJoin, offeredRelation, parentNotCheckedText,
  relationOptions, relationshipsFailedText, rankRelations, relationshipsUnavailable, secondHalves, sortRelations, targetJoin
} from './link-join';
import { UnparsedEditsService } from '../../../services/unparsed-edits.service';
import { LinkAliasModeService } from '../../../../../services/link-alias-mode.service';
import { BuilderUiEventsService } from '../../../services/builder-ui-events.service';
import { LinkTypeGroup, linkTypeGroups } from './link-type-groups';
import { LinkPlace } from '../../../models/filtering-link';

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
  filter: ListFilterView;
}

/** What a link-entity node needs to say about the entity above it. */
const NO_RELATIONSHIPS: LinkEntityResponseModel = { OneToManyRelationships: [], ManyToOneRelationships: [], ManyToManyRelationships: [] };

function linkJoinOf(node: ModelNode): JoinColumns {
  return {
    entity: attributeValue(node, AttributeData.Link.Entity.EditorName) ?? '',
    from: attributeValue(node, AttributeData.Link.From.EditorName) ?? '',
    to: attributeValue(node, AttributeData.Link.To.EditorName) ?? ''
  };
}

const sameJoin = (a: JoinColumns, b: JoinColumns) => a.entity === b.entity && a.from === b.from && a.to === b.to;

@Component({
    imports: [
        FloatFieldComponent,
        AutocompleteFieldDirective,
        FieldErrorComponent,
        EntityColumnsNoteComponent,
        EmptyEntitiesComponent,
        ListFilterEmptyPipe,
        ListFilterFooterComponent,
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
        ColumnsEntryComponent,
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
  private formErrors = inject(FormErrorsFactory);
  private checks = inject(QueryChecksService);
  private readonly listFilter = inject(ListFilterService);
  private unparsedEdits = inject(UnparsedEditsService);
  private uiEvents = inject(BuilderUiEventsService);
  private session = inject(SessionStore);
  private readonly signInState = inject(SignInState);
  private store = inject(QueryStore);
  private linkAlias = inject(LinkAliasModeService);
  private node: NodeBinding;

  errors: FormErrors;

  readonly nodeId = input.required<string>();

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
  entityFilter$: Observable<ListFilterView>;
  fromFilter$: Observable<ListFilterView>;
  toFilter$: Observable<ListFilterView>;
  fromSignInText$: Observable<string>;
  toSignInText$: Observable<string>;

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
  relationshipsWaitForSignIn$: Observable<boolean>;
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

  private readonly entityList = viewChild.required<AutocompleteFieldDirective>('entityList');

  ngOnInit() {
    // First: the lists below start from the text the fields hold
    this.node = new NodeBinding(this.store, this.nodeId(), this.destroyRef);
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
      this.nodeId(), this.store, this.checks.entityName$(this.nodeId()), columnListSourceOf(this.attributeService));
  }

  // ---- Mode ----

  onModeChange(mode: EntityListMode) {
    this.modeChosen = true;
    if (mode !== this.mode$.value) {
      this.mode$.next(mode);
    }
  }

  /** Until the user chooses a mode, it follows the parent and the relationships as they arrive. */
  private followDefaultMode() {
    combineLatest([this.parentIsValid$, this.latestOptions$]).pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe(([parentIsValid, options]) => {
      if (!this.modeChosen) {
        const match = findMatch(options, this.currentName(), this.currentValue(AttributeData.Link.From), this.currentValue(AttributeData.Link.To));
        const remembered = offeredRelation(options, this.relationMemory.get(this.nodeId()), this.currentName());
        this.mode$.next(defaultMode(parentIsValid, this.currentName(), match, remembered));
      }
    });
  }

  private latestOptions$: Observable<RelationOption[]>;

  // The parent changes when a link is put above this node (an N:N pair), so every stream follows it by id
  private ownerId$(nodeId: string): Observable<string | undefined> {
    return this.store.select(state => indexOf(state.tree).ownerOf.get(nodeId)?.id);
  }

  private parentValidity$(): Observable<boolean> {
    return this.ownerId$(this.nodeId()).pipe(switchMap(parentId => entityNameIsValid$(this.checks, parentId)), distinctUntilChanged());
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

  /** When the parent is the intersect link of an N:N pair of its own parent: the other half of that pair. */
  private secondHalves$(primaryKeys$: Observable<PrimaryKeyOf>): Observable<RelationOption[]> {
    return this.ownerId$(this.nodeId()).pipe(
      switchMap(parentId => !parentId ? of([] as RelationOption[]) : this.ownerId$(parentId).pipe(
        // The entity of the fetch has no entity above it, so a parent that has one is a link-entity
        switchMap(grandparentId => !grandparentId ? of([] as RelationOption[]) : combineLatest([
          parentEntityMetadata$<LinkEntityResponseModel>(this.checks, grandparentId, this.linkEntitiesSource()),
          primaryKeys$,
          this.store.node$(parentId).pipe(map(linkJoinOf), distinctUntilChanged(sameJoin))
        ]).pipe(
          map(([linkEntities, keyOf, intersect]) => secondHalves(relationOptions(linkEntities, keyOf).manyToMany, intersect))
        ))
      ))
    );
  }

  // ---- Relationships ----

  private setupRelationships() {
    const primaryKeys$ = this.primaryKeys$();

    this.linkEntities$ = this.ownerId$(this.nodeId()).pipe(
      switchMap(parentId => parentEntityMetadata$<LinkEntityResponseModel>(this.checks, parentId, this.linkEntitiesSource(this.isLoadingLinkEntities$, this.relationshipsFailed$))),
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

    this.parentName$ = this.ownerId$(this.nodeId()).pipe(
      switchMap(parentId => parentId ? this.store.attribute$(parentId, AttributeData.Entity.Name.EditorName) : of('')),
      map(name => name ?? ''),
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
      listSearchWithCurrent$(this.entityNameFormControl),
      sortedRelations$,
      this.listFilter.tables$()
    ]).pipe(
      map(([search, relations, filter]) => this.filterRelations(search, relations, filter))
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
  private readonly listedEntities$ = new BehaviorSubject<EntityModel[]>([]);

  private setupEntityAutocomplete() {
    const entities$ = listOrEmpty$(() => this.entityService.getEntities(this.isLoadingEntities$), {
      empty: [] as EntityModel[],
      loading$: this.isLoadingEntities$,
      failed$: this.entitiesFailed$,
      retryOn$: this.entityService.changes$
    }, 'of entities').pipe(tap(entities => {
      this.knownEntities = entities ?? [];
      this.knownEntitiesEnvironment = this.session.environment?.url ?? null;
      this.listedEntities$.next(this.knownEntities);
    }));

    const list$ = warm$(filteredSuggestions$(this.entityNameFormControl, entities$, this.listFilter.tables$()), this.destroyRef);
    this.filteredEntities$ = list$.pipe(map(list => list.items));
    this.entityFilter$ = list$.pipe(map(list => list.filter));
  }

  private setupFromAttributeAutocomplete() {
    // Only for a valid name: a name being typed is not looked up
    const attributes$ = validEntityMetadata$(this.checks, this.nodeId(), this.joinAttributes(this.isLoadingFromAttributes$));

    const filter$ = columnsFilter$(this.listFilter, validEntityMetadata$(this.checks, this.nodeId(), TABLE_NAME));
    const list$ = warm$(filteredSuggestions$(this.fromAttributeFormControl, attributes$, filter$), this.destroyRef);
    this.filteredFromAttributes$ = list$.pipe(map(list => list.items));
    this.fromFilter$ = list$.pipe(map(list => list.filter));
    this.fromSignInText$ = columnsSignInText$(this.signInState.needed$, attributes$);
  }

  private setupToAttributeAutocomplete() {
    const attributes$ = this.ownerId$(this.nodeId()).pipe(
      switchMap(parentId => parentEntityMetadata$(this.checks, parentId, this.joinAttributes(this.isLoadingToAttributes$))),
      shareReplay({ bufferSize: 1, refCount: true }));

    const table$ = this.ownerId$(this.nodeId()).pipe(switchMap(parentId => parentEntityMetadata$(this.checks, parentId, TABLE_NAME)));
    const list$ = warm$(filteredSuggestions$(this.toAttributeFormControl, attributes$, columnsFilter$(this.listFilter, table$)), this.destroyRef);
    this.filteredToAttributes$ = list$.pipe(map(list => list.items));
    this.toFilter$ = list$.pipe(map(list => list.filter));
    this.toSignInText$ = columnsSignInText$(this.signInState.needed$, attributes$);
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
  private filterRelations(search: ListSearch & { current: string }, relations: { oneToMany: RelationOption[]; manyToOne: RelationOption[]; manyToMany: RelationOption[]; secondHalves: RelationOption[] }, filter: ListFilterState): FilteredRelations {
    const text = search.text.toLowerCase();
    // The table on the other end decides; the relationships of the value the field holds stay
    const current = search.current.trim().toLowerCase();
    let hidden = 0;
    const offered = (options: RelationOption[]) => !filter.hidden.size ? options : options.filter(option => {
      const entity = option.entity.toLowerCase();
      if (entity === current || !filter.hidden.has(entity) || this.isChosen(option)) return true;
      // `rankRelations` says what the typed text finds
      if (!search.typing || rankRelations([option], text).length) hidden++;
      return false;
    });
    const chosenFirst = (options: RelationOption[]) => {
      const chosen = options.filter(option => this.isChosen(option));
      return chosen.length ? [...chosen, ...options.filter(option => !chosen.includes(option))] : options;
    };

    const found = [relations.secondHalves, relations.oneToMany, relations.manyToOne, relations.manyToMany]
      .map(options => search.typing ? rankRelations(offered(options), text) : chosenFirst(offered(options)));
    // Each kind gets an equal share of the limit, plus what the others leave free
    const [halves, oneToMany, manyToOne, manyToMany] = distributeLimit(found.map(options => options.length), SUGGESTION_LIMIT)
      .map((count, index) => found[index].slice(0, count));

    const kinds: RelationKind[] = ['N:N half', '1:N', 'N:1', 'N:N'];
    const groups = [halves, oneToMany, manyToOne, manyToMany]
      .map((options, index) => ({ kind: kinds[index], options }))
      .filter(group => group.options.length);
    const { status, name, shortName } = filter;
    return {
      oneToMany, manyToOne, manyToMany, secondHalves: halves, groups,
      filter: { status, name, shortName, hidden, search: search.typing ? search.text : '', empty: !groups.length }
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
    const hasEnvironment$ = this.session.environment$.pipe(map(environment => !!environment), distinctUntilChanged());
    const parentCouldNotCheck$ = this.ownerId$(this.nodeId()).pipe(
      switchMap(parentId => entityNameCouldNotBeChecked$(this.checks, parentId)), distinctUntilChanged());

    this.relationshipsUnavailable$ = combineLatest([
      hasEnvironment$, parentCouldNotCheck$, this.parentIsValid$, this.isLoadingLinkEntities$, this.relationshipsFailed$
    ]).pipe(
      map(([hasEnvironment, parentCouldNotCheck, parentIsValid, loading, failed]) =>
        relationshipsUnavailable({ hasEnvironment, parentCouldNotCheck, parentIsValid, loading, failed })),
      distinctUntilChanged()
    );
    this.entitiesEmptyReason$ = emptyListReason$(hasEnvironment$,
      waitsForSignIn$(this.signInState.needed$, this.listedEntities$), this.isLoadingEntities$, this.entitiesFailed$);
    this.relationshipsWaitForSignIn$ = waitsForSignIn$(this.signInState.needed$, this.latestOptions$);

    this.card$ = combineLatest([
      this.mode$, this.parentName$, this.parentIsValid$, this.isLoadingLinkEntities$,
      // Name, From and To from one stream: a command changes them at once. The link to the target is under this node too
      this.store.node$(this.nodeId()),
      // Before the relationships arrive the card already says that they are loading
      this.latestOptions$.pipe(startWith([] as RelationOption[])), this.note$, this.dissolved$,
      hasEnvironment$, parentCouldNotCheck$, this.relationshipsFailed$
    ]).pipe(
      // From and To that match a relationship make it the remembered one, whichever way they got there
      tap(([, , , , node, options]) => {
        const { entity, from, to } = linkJoinOf(node);
        const match = findMatch(options, entity, from, to);
        if (match) {
          this.relationMemory.remember(this.nodeId(), match);
        }
      }),
      map(([mode, parentName, parentIsValid, loading, node, options, note, dissolved, hasEnvironment, parentCouldNotCheck, relationshipsFailed]) => {
        const { entity: name, from, to } = linkJoinOf(node);
        const match = findMatch(options, name, from, to);
        const targetLinkPresent = match?.kind === 'N:N' ? !!linkCommands.findTargetLink(node, targetJoin(match)) : undefined;
        // Relationships that are listed came from an environment, even while the session has just lost it
        return describeJoin({ mode, parentName, parentIsValid, loading, hasEnvironment: hasEnvironment || options.length > 0, parentCouldNotCheck, relationshipsFailed,
          name, from, to, options, note, dissolved, targetLinkPresent, remembered: this.relationMemory.get(this.nodeId()) });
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
    this.typeWarnings$ = combineLatest([linkJoinWarnings$(this.checks.checks$, this.nodeId(), source), this.fromError$, this.toError$]).pipe(
      map(([messages, fromError, toError]) => fromError || toError ? [] : messages),
      takeUntilDestroyed(this.destroyRef)
    );
  }

  /** The ids of the messages that belong to an input, for aria-describedby; empty when there are none. */
  describedBy(...ids: (string | false | null | undefined | number)[]): string {
    return ids.filter(Boolean).join(' ');
  }

  private setupErrors() {
    this.errors = this.formErrors.create(this.nodeId(), {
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
    // The parent and the type of the parent change without this node changing, so the whole tree is followed
    const tree$ = this.store.tree$;

    this.linkPlace$ = tree$.pipe(map(tree => linkPlaceOf(indexOf(tree), this.nodeId())), distinctUntilChanged());
    this.linkTypeGroups$ = combineLatest([this.linkPlace$, this.attributeValue$(AttributeData.Link.Type)]).pipe(
      map(([place, type]) => linkTypeGroups(place, type.trim()))
    );

    this.filtersOnlyNote$ = combineLatest([tree$, this.errors.field(AttributeData.Link.Type.EditorName).message$]).pipe(
      map(([tree, error]) => error ? '' : this.filtersOnlyNote(indexOf(tree))),
      distinctUntilChanged()
    );
  }

  private filtersOnlyNote(index: TreeIndex): string {
    const link = index.byId.get(this.nodeId());
    const type = (link && attributeValue(link, AttributeData.Link.Type.EditorName) || '').trim().toLowerCase();
    const filtering = isFilteringLink(index, this.nodeId());
    if (!filtering && !['exists', 'in'].includes(type)) return '';

    const pair = !type && filtering ? pairTypeOf(index, this.nodeId()) : null;
    const note = 'Returns no columns of this table, only filters the parent rows';
    return pair ? `${note}. Link type of this N:N pair: ${pair.type}, set on ${pair.entity}` : note;
  }

  private attributeValue$(attributeData: IAttributeData): Observable<string> {
    return this.store.attribute$(this.nodeId(), attributeData.EditorName).pipe(
      map(value => value ?? ''),
      takeUntilDestroyed(this.destroyRef)
    );
  }

  // ---- Committing the entity ----

  private currentValue(attributeData: IAttributeData): string {
    return this.node.value(attributeData.EditorName) ?? '';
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
      this.node.dispatch(linkCommands.setLinkEntity(this.nodeId(), name));
      return;
    }

    this.unparsedEdits.run(() => {
      const left = this.pairToLeave();
      const cleared = !!(this.currentValue(AttributeData.Link.From) || this.currentValue(AttributeData.Link.To));
      this.node.dispatch(linkCommands.setLinkEntity(this.nodeId(), name, { pairTarget: left?.target, aliasMode: this.linkAlias.mode }));
      if (left) {
        this.relationMemory.forget(this.nodeId());
      }

      // Back to the entity of the remembered relationship: the card offers Restore instead of the note
      const returned = !!offeredRelation(this.latestOptions, this.relationMemory.get(this.nodeId()), name);
      this.setNote(!returned && (cleared || left) ? (name ? 'changed' : 'cleared') : null, left?.dissolved);
    });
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

  // An action runs as a whole or not at all: after "Cancel" of the question about unparsed edits the memory,
  // the card and the field stay as they were. Inside it a command is applied at once

  /** A real pick of a relationship: its entity, from and to are written together. */
  pickRelation(option: RelationOption) {
    this.unparsedEdits.run(() => {
      if (option.kind === 'N:N') {
        this.pickManyToMany(option);
        return;
      }

      const left = this.pairToLeave();
      this.node.dispatch(linkCommands.pickRelation(this.nodeId(), nodeJoin(option),
        { pairTarget: left?.target, aliasMode: this.linkAlias.mode }));
      // Also when nothing changed: the field may still hold the search text
      this.entityNameFormControl.setValue(option.entity);
      this.relationMemory.remember(this.nodeId(), option);
      this.setNote('filled', left?.dissolved);
    });
  }

  /** The N:N option this link is the intersect link of, as its values or, once they were edited, its memory say. */
  private currentJunctionOption(): RelationOption | null {
    const manyToMany = this.latestOptions.filter(option => option.kind === 'N:N');
    const remembered = this.relationMemory.get(this.nodeId());
    return findMatch(manyToMany, this.currentName(), this.currentValue(AttributeData.Link.From), this.currentValue(AttributeData.Link.To))
      ?? (remembered?.kind === 'N:N' && nodeJoin(remembered).entity.toLowerCase() === this.currentName().toLowerCase() ? remembered : null);
  }

  /**
   * The N:N pair this link is the intersect link of and stops being with its next change: what the command is told,
   * and what the card says. Read before the command, which removes the link to the target when it is empty.
   */
  private pairToLeave(): { target: JoinColumns; dissolved: PairDissolved } | null {
    const pair = this.currentJunctionOption();
    if (!pair) {
      return null;
    }

    const target = targetJoin(pair);
    const link = linkCommands.findTargetLink(nodeOf(this.store.state, this.nodeId())!, target);
    const removedEmptyLink = !!link && linkCommands.isEmptyLink(link);
    return { target, dissolved: { target: pair.entity, removedEmptyLink, keptLink: !!link && !removedEmptyLink } };
  }

  /**
   * N:N: this link becomes the target and an intersect link goes above it, so what hangs under the link
   * (attributes, filters, links, alias) stays where it is. A link that is already the intersect link of a pair
   * changes to the new pair instead, and the link to the target under it follows.
   */
  private pickManyToMany(option: RelationOption) {
    const previous = this.currentJunctionOption();
    if (previous) {
      this.changePair(previous, option);
      return;
    }

    const pair = { intersect: option.junction!, target: targetJoin(option) };
    this.node.dispatch(linkCommands.pickManyToMany(this.nodeId(), pair, this.linkAlias.mode));
    this.entityNameFormControl.setValue(option.entity);
    // The intersect link the command made is the parent of this node now
    this.rememberPair(indexOf(this.store.state.tree).parentOf.get(this.nodeId())!.id, this.nodeId(), option);
    this.setNote('filled');
  }

  private changePair(previous: RelationOption, option: RelationOption) {
    const pair = { intersect: option.junction!, target: targetJoin(option) };
    const hadTarget = !!linkCommands.findTargetLink(nodeOf(this.store.state, this.nodeId())!, targetJoin(previous));

    this.node.dispatch(linkCommands.changePair(this.nodeId(), pair, targetJoin(previous), this.linkAlias.mode));
    this.entityNameFormControl.setValue(pair.intersect.entity);
    // The command selects the link to the target
    this.rememberPair(this.nodeId(), this.store.state.selectedId, option);
    if (!hadTarget) {
      this.uiEvents.requestFormFocus('first-empty');
    }
  }

  private rememberPair(intersectId: string, targetId: string, option: RelationOption) {
    this.relationMemory.remember(intersectId, option);
    this.relationMemory.remember(targetId, { ...option, kind: 'N:N half' });
  }

  /** Adds the link to the target of an N:N option under this intersect link and selects it. */
  addTargetLink(option: RelationOption) {
    this.unparsedEdits.run(() => {
      this.node.dispatch(linkCommands.addTargetLink(this.nodeId(), targetJoin(option), this.linkAlias.mode));
      this.relationMemory.remember(this.store.state.selectedId, { ...option, kind: 'N:N half' });
      this.uiEvents.requestFormFocus('first-empty');
    });
  }

  /** Puts From and To back to the relationship the user left; the entity stays. */
  restoreRelation(option: RelationOption) {
    this.unparsedEdits.run(() => {
      this.node.dispatch(linkCommands.restoreRelation(this.nodeId(), nodeJoin(option)));
      this.setNote('restored');
    });
    // The button leaves with the broken card: the focus goes to the card, which says what happened
    this.focusField('link-join-status');
  }

  // There is no event of a pick in the autocomplete: typing and picking both change its value. Enter is read
  // before the autocomplete handles it, from the option it is about to select; a click goes through the option.
  private onEnterBeforeAutocomplete = (event: KeyboardEvent) => {
    const input = event.target;
    if (event.key !== 'Enter' || !(input instanceof HTMLInputElement) || input.id !== 'link-entity-name') {
      return;
    }

    const text = this.entityNameFormControl.value;
    const typedWins = this.mode$.value === 'all' && this.entityList().keepTypedName(namesEntity(text, this.knownEntities));
    const key = typedWins ? null : highlightedOption(input, 'data-link-option');
    this.errors.field(AttributeData.Link.Entity.EditorName).enter();

    if (!key) {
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
    // Before every subscriber of the controls: the question comes with the first change of a control
    this.unparsedEdits.guardControls(
      this.entityNameFormControl, this.fromAttributeFormControl, this.toAttributeFormControl, this.linkTypeFormControl,
      this.aliasFormControl, this.intersectFormControl, this.visibleFormControl);

    // The node follows the field only when it is committed; here the field follows the node
    this.node.follow(this.entityNameFormControl, AttributeData.Link.Entity.EditorName, { changeDetector: this.cdr });

    // Emptying the field clears the entity at once (a typed name is applied on Enter or blur)
    this.entityNameFormControl.valueChanges.pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe(value => {
      this.errors.field(AttributeData.Link.Entity.EditorName).typing();
      if (!value && this.currentName()) {
        this.commitEntityName('');
      }
    });

    this.node.bind(this.fromAttributeFormControl, AttributeData.Link.From.EditorName, { changeDetector: this.cdr });
    this.node.bind(this.toAttributeFormControl, AttributeData.Link.To.EditorName, { changeDetector: this.cdr });
    this.node.bind(this.linkTypeFormControl, AttributeData.Link.Type.EditorName, { changeDetector: this.cdr });
    this.node.bind(this.aliasFormControl, AttributeData.Link.Alias.EditorName, { changeDetector: this.cdr });

    // An edit of From or To is the user's own: what the card said about the last change is out of date
    for (const control of [this.fromAttributeFormControl, this.toAttributeFormControl]) {
      control.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.setNote(null));
    }

    this.bindCheckbox(this.intersectFormControl, AttributeData.Link.Intersect);
    this.bindCheckbox(this.visibleFormControl, AttributeData.Link.Visible);
  }

  private bindCheckbox(control: FormControl<boolean | null>, attributeData: IAttributeData) {
    this.node.bind<boolean>(control, attributeData.EditorName, { fromModel: value => isFetchXmlTrue(value), changeDetector: this.cdr });
  }

  advancedSummary(): string {
    const on = [this.intersectFormControl.value && 'Intersect', this.visibleFormControl.value && 'Visible'].filter(Boolean);
    return on.length ? `${on.join(', ')} on` : 'Intersect, Visible';
  }

  ngOnDestroy() {
    this.hostElement?.removeEventListener('keydown', this.onEnterBeforeAutocomplete, true);
  }
}
