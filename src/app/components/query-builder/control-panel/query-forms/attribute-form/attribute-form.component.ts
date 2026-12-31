import { FloatFieldComponent } from '../../../../shared/float-field/float-field.component';
import { Component, OnInit, ChangeDetectionStrategy, ChangeDetectorRef, DestroyRef, inject, input } from '@angular/core';
import { FormBuilder, FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Observable, debounceTime, BehaviorSubject, combineLatest } from 'rxjs';
import { distinctUntilChanged, map, shareReplay } from 'rxjs/operators';
import { AttributeModel } from 'src/app/models/incoming/attrubute/attribute-model';
import { AttributeEntityService } from '../../../services/entity-services/attribute-entity.service';
import { AttributeData } from '../../../models/constants/attribute-data';
import { CommonModule } from '@angular/common';
import { FormShellComponent } from '../shared/form-shell.component';
import { FormsModule } from '@angular/forms';
import { isMinMaxType, isNumericType } from '../../../models/constants/aggregate-column-types';
import { isFetchXmlTrue } from '../../../models/fetch-xml-boolean';
import { AttributeNames } from '../../../models/constants/attribute-names';
import {
  DATE_GROUPING_CHOICES, FUNCTION_CHOICES, TIME_ZONE_DEFAULT, TIME_ZONE_UTC, functionOf, isGrouped, roleOf, roleText,
  suggestAlias, timeZoneOf
} from '../helpers/aggregate-role';
import { setAggregateRole, setDateGrouping, setDistinct, setTimeZone } from '../../../core/field-commands';
import { attributeValue } from '../../../core/model-node';
import { indexOf } from '../../../core/tree-index';
import { QueryStore } from '../../../store/query-store';
import { DuplicateAttributesService } from 'src/app/services/duplicate-attributes.service';
import { parentEntityMetadata$, validEntityMetadata$ } from '../helpers/entity-metadata';
import { columnsSignInText$ } from '../helpers/empty-list-reason';
import { SignInState } from 'src/app/tabs/sign-in-state';
import { hiddenSuggestions$ } from '../helpers/hidden-suggestions';
import { NodeBinding } from '../helpers/node-binding';
import { QueryChecksService } from '../../../services/query-checks.service';
import { filteredSuggestions$, warm$ } from '../helpers/suggestions';
import { ListFilterEmptyPipe } from '../../../list-filter/list-filter-empty.pipe';
import { ListFilterFooterComponent } from '../../../list-filter/list-filter-footer.component';
import { TABLE_NAME, columnsFilter$ } from '../../../list-filter/list-filter-lists';
import { ListFilterView } from '../../../models/list-filter';
import { ListFilterService } from '../../../services/list-filter.service';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { HlmSelectImports } from '@spartan-ng/helm/select';
import { HlmCheckbox } from '@spartan-ng/helm/checkbox';
import { HlmLabel } from '@spartan-ng/helm/label';
import { NgIcon } from '@ng-icons/core';
import { HlmAutocompleteImports } from '@spartan-ng/helm/autocomplete';
import { HlmInputGroupImports } from '@spartan-ng/helm/input-group';
import { HlmSpinner } from '@spartan-ng/helm/spinner';
import { AutocompleteFieldDirective } from '../helpers/autocomplete-field.directive';
import { clearAndFocus, focusKeepingListClosed } from '../helpers/clear-field';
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
        ListFilterEmptyPipe,
        ListFilterFooterComponent,
        UnplacedErrorsComponent,
        NgIcon,
        HlmSpinner,
        HlmInputGroupImports,
        HlmAutocompleteImports,
        HlmButtonImports,
        HlmSelectImports,
        HlmCheckbox,
        HlmLabel,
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
  private store = inject(QueryStore);
  private duplicateAttributes = inject(DuplicateAttributesService);
  private destroyRef = inject(DestroyRef);
  private cdr = inject(ChangeDetectorRef);
  private formErrors = inject(FormErrorsFactory);
  private checks = inject(QueryChecksService);
  private listFilter = inject(ListFilterService);
  private readonly signInState = inject(SignInState);

  errors: FormErrors;
  readonly clearAndFocus = clearAndFocus;

  readonly functionChoices = FUNCTION_CHOICES;
  readonly dateGroupingChoices = DATE_GROUPING_CHOICES;
  readonly roleText = roleText;
  readonly dateGroupingText = (value: string): string => DATE_GROUPING_CHOICES.find(choice => choice.value === value)?.label ?? value;
  readonly timeZoneText = (value: string): string => value === TIME_ZONE_UTC ? 'UTC' : 'User time zone';

  /** Use as: Group by, an aggregate function, or both when the XML has both. */
  readonly roleControl = new FormControl('');
  readonly dateGroupingControl = new FormControl('');
  readonly timeZoneControl = new FormControl(TIME_ZONE_DEFAULT);
  readonly distinctControl = new FormControl(false);

  /** Once a field is shown it stays, so that clearing its value does not take it away under the focus. */
  roleShown$: Observable<boolean>;
  /** Aggregate is off on the Fetch node but the attribute still has a role: the role can be taken away here. */
  offerNone$: Observable<boolean>;
  dateGroupingShown$: Observable<boolean>;
  timeZoneShown$: Observable<boolean>;
  distinctShown$: Observable<boolean>;
  /** A prefix of the hint of a function in the list, such as `for numbers · `, for a column the function does not suit. */
  functionHints$: Observable<Record<string, string>>;
  aliasSuggestion$: Observable<string | null>;

  private columns$: Observable<AttributeModel[]>;

  readonly nodeId = input.required<string>();
  private node: NodeBinding;

  private unparsedEdits = inject(UnparsedEditsService);

  attributeForm: FormGroup;
  filteredAttributes$: Observable<AttributeModel[]>;
  attributeFilter$: Observable<ListFilterView>;
  attributesSignInText$: Observable<string>;

  // Add loading indicator state
  readonly isLoadingAttributes$ = new BehaviorSubject<boolean>(false);
  private nameAttributeData = AttributeData.Attribute.Name;
  private aliasAttributeData = AttributeData.Attribute.Alias;

  private nameInputName = this.nameAttributeData.EditorName;
  private aliasInputName = this.aliasAttributeData.EditorName;

  ngOnInit() {
    this.node = new NodeBinding(this.store, this.nodeId(), this.destroyRef);
    this.errors = this.formErrors.create(this.nodeId(), {
      [this.nameAttributeData.EditorName]: 'afterLeave',
      [this.aliasAttributeData.EditorName]: 'immediately',
      // Group by has no input of its own: its errors show under Use as
      [AttributeData.Attribute.Aggregate.EditorName]: { timing: 'immediately', alsoShows: [AttributeData.Attribute.GroupBy.EditorName] },
      [AttributeData.Attribute.GroupBy.EditorName]: 'immediately',
      [AttributeData.Attribute.DateGrouping.EditorName]: 'immediately',
      [AttributeData.Attribute.UserTimeZone.EditorName]: 'immediately',
      [AttributeData.Attribute.Distinct.EditorName]: 'immediately'
    }, this.destroyRef);
    this.initializeForm();
    this.setupAggregateFields();
  }

  private initializeForm() {
    this.attributeForm = this.fb.group({
      [this.nameInputName]: [''],
      [this.aliasInputName]: ['']
    });

    // Before the bindings fill the inputs: the list starts unfiltered
    this.setupAttributeAutocomplete();

    this.unparsedEdits.guardControls(this.attributeForm.get(this.nameInputName)!, this.attributeForm.get(this.aliasInputName)!);

    this.setupBindings();
  }

  private setupBindings() {
    [this.nameInputName, this.aliasInputName].forEach(name =>
      this.node.bind(this.attributeForm.get(name)!, name, { changeDetector: this.cdr }));
  }

  private setupAttributeAutocomplete() {
    // Read once: an attribute never gets another owner while its form is open
    const ownerId = indexOf(this.store.state.tree).ownerOf.get(this.nodeId())?.id;
    const attributes$ = this.columns$ = parentEntityMetadata$<AttributeModel[]>(this.checks, ownerId, {
      load: (entityName, loading) => this.attributeService.getAttributes(entityName, loading),
      empty: [],
      loading$: this.isLoadingAttributes$,
      retryOn$: this.attributeService.changes$
    });

    const filter$ = columnsFilter$(this.listFilter, validEntityMetadata$(this.checks, ownerId, TABLE_NAME));
    const list$ = warm$(
      filteredSuggestions$(this.attributeForm.get(this.nameInputName)!, attributes$, filter$,
        hiddenSuggestions$(this.store, this.duplicateAttributes, this.nodeId()))
        .pipe(debounceTime(50)),
      this.destroyRef
    );
    this.filteredAttributes$ = list$.pipe(map(list => list.items));
    this.attributesSignInText$ = columnsSignInText$(this.signInState.needed$, attributes$);
    this.attributeFilter$ = list$.pipe(map(list => list.filter));
  }

  private setupAggregateFields() {
    const id = this.nodeId();
    const aggregate$ = this.text$(AttributeNames.attributeAggregate);
    const groupBy$ = this.text$(AttributeNames.attributeGroupBy);
    const dateGrouping$ = this.text$(AttributeNames.attributeDateGrouping);
    const userTimeZone$ = this.text$(AttributeNames.attributeUserTimeZone);
    const distinct$ = this.text$(AttributeNames.attributeDistinct);
    const isAggregate$ = this.store.tree$.pipe(
      map(root => isFetchXmlTrue(attributeValue(root, AttributeNames.rootAggregate) ?? '')),
      distinctUntilChanged()
    );

    // From the node, not from the two attributes apart: a command changes both at once
    const role$ = this.store.node$(id).pipe(
      map(node => roleOf(attributeValue(node, AttributeNames.attributeAggregate) ?? '', attributeValue(node, AttributeNames.attributeGroupBy) ?? '')),
      distinctUntilChanged()
    );
    const columnType$ = combineLatest([this.columns$, this.text$(AttributeNames.attributeName)]).pipe(
      map(([columns, name]) => columns.find(column => column.logicalName === name)?.attributeType ?? null),
      distinctUntilChanged()
    );

    // The node leads, the controls follow without an event; only a change of the user reaches the node
    this.follow(this.roleControl, role$);
    this.follow(this.dateGroupingControl, dateGrouping$);
    this.follow(this.timeZoneControl, userTimeZone$.pipe(map(timeZoneOf)));
    this.follow(this.distinctControl, distinct$.pipe(map(isFetchXmlTrue)));
    this.unparsedEdits.guardControls(this.roleControl, this.dateGroupingControl, this.timeZoneControl, this.distinctControl);

    this.roleControl.valueChanges.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(role => this.node.dispatch(setAggregateRole(id, role ?? '')));
    this.dateGroupingControl.valueChanges.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(value => this.node.dispatch(setDateGrouping(id, value ?? '')));
    this.timeZoneControl.valueChanges.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(value => this.node.dispatch(setTimeZone(id, value === TIME_ZONE_UTC)));
    this.distinctControl.valueChanges.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(value => this.node.dispatch(setDistinct(id, !!value)));

    let roleShown = false;
    this.roleShown$ = combineLatest([isAggregate$, aggregate$, groupBy$]).pipe(
      map(([isAggregate, aggregate, groupBy]) => roleShown = roleShown || isAggregate || !!aggregate || !!groupBy),
      distinctUntilChanged()
    );
    this.offerNone$ = combineLatest([isAggregate$, role$]).pipe(map(([isAggregate, role]) => !isAggregate && !!role), distinctUntilChanged());

    // A column of unknown type (no environment, the list not loaded) hides nothing
    this.dateGroupingShown$ = combineLatest([role$, columnType$, dateGrouping$]).pipe(
      map(([role, type, dateGrouping]) => (isGrouped(role) && (type === null || type === 'DateTime')) || !!dateGrouping),
      distinctUntilChanged()
    );
    this.timeZoneShown$ = combineLatest([dateGrouping$, userTimeZone$]).pipe(
      map(([dateGrouping, userTimeZone]) => !!dateGrouping || !!userTimeZone),
      distinctUntilChanged()
    );
    this.distinctShown$ = combineLatest([role$, distinct$]).pipe(
      map(([role, distinct]) => functionOf(role) === 'countcolumn' || !!distinct),
      distinctUntilChanged()
    );

    this.functionHints$ = columnType$.pipe(
      map(type => type === null ? {} : {
        ...(isNumericType(type) ? {} : { sum: 'numbers only · ', avg: 'numbers only · ' }),
        ...(isMinMaxType(type) ? {} : { min: 'numbers and dates · ', max: 'numbers and dates · ' })
      }),
      distinctUntilChanged((a, b) => JSON.stringify(a) === JSON.stringify(b))
    );

    // Other attributes of the query decide which name is free, so it follows the tree, not the node
    this.aliasSuggestion$ = this.store.tree$.pipe(
      map(tree => suggestAlias(tree, id)),
      distinctUntilChanged(),
      shareReplay({ bufferSize: 1, refCount: true })
    );
  }

  /** The trimmed value of an attribute of the node; empty while the node does not have it. */
  private text$(name: string): Observable<string> {
    return this.store.attribute$(this.nodeId(), name).pipe(map(value => (value ?? '').trim()), distinctUntilChanged());
  }

  private follow<T>(control: FormControl<T>, value$: Observable<T>) {
    value$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(value => {
      if (control.value !== value) {
        control.setValue(value, { emitEvent: false });
        this.cdr.markForCheck();
      }
    });
  }

  useSuggestedAlias(alias: string) {
    this.attributeForm.get(this.aliasInputName)!.setValue(alias);
    focusKeepingListClosed(document.getElementById('attribute-alias'));
  }
}
