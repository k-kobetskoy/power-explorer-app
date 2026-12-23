import { OnInit, Component, ChangeDetectionStrategy, ChangeDetectorRef, DestroyRef, Injector, afterNextRender, inject, input } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl } from '@angular/forms';
import { BehaviorSubject, Observable, Subject, combineLatest } from 'rxjs';
import { distinctUntilChanged, map } from 'rxjs/operators';
import { comparesColumns } from '../../models/constants/column-comparison';
import { CompareMode } from './shared/compare-mode-toggle.component';
import { AttributeNames } from 'src/app/components/query-builder/models/constants/attribute-names';
import { UiInputProperty } from '../../models/abstract/ui-input-property';
import { AttributeType } from '../../models/constants/dataverse/attribute-types';
import { FilterStaticData } from '../../models/constants/ui/filter-static-data';
import { setCompareMode, setOperator } from '../../core/condition-commands';
import { setAttribute } from '../../core/field-commands';
import { attributeValue } from '../../core/model-node';
import { focusKeepingListClosed } from './helpers/clear-field';
import { NodeBinding } from './helpers/node-binding';
import { FormErrors } from './shared/form-errors';
import { VALUES_FIELD } from '../../models/node-errors';
import { UnparsedEditsService } from '../../services/unparsed-edits.service';
import { AttributeEntityService, isDateOnly } from '../../services/entity-services/attribute-entity.service';
import { columnOwnerMetadata$ } from './helpers/entity-metadata';
import { QueryChecksService } from '../../services/query-checks.service';
import { QueryStore } from '../../store/query-store';

/**
 * The operator and the value of a condition for one attribute. The form lives as long as the node and
 * the attribute do: a node or an attribute that changes gets a new form.
 */
@Component({
    template: '', changeDetection: ChangeDetectionStrategy.OnPush,
    standalone: false
})
export class OperatorValueBaseFormComponent implements OnInit {
    protected destroyRef = inject(DestroyRef);
    protected cdr = inject(ChangeDetectorRef);
    protected checks = inject(QueryChecksService);
    protected store = inject(QueryStore);
    private unparsedEdits = inject(UnparsedEditsService);
    private focusInjector = inject(Injector);
    private attributeService = inject(AttributeEntityService);
    private node: NodeBinding;

    operatorFormControl = new FormControl('');
    valueFormControl = new FormControl('');

    showMultiValueInput$ = new BehaviorSubject<boolean>(false);

    /** Value or Column. The condition is in the Column mode while it has `valueof`, also an empty one. */
    compareControl = new FormControl<CompareMode>('value');
    /** The condition has `valueof`. */
    columnMode$ = new BehaviorSubject<boolean>(false);
    /** The switch between a value and a column is offered: the operator can compare columns and the select offers it for this column. */
    canCompare$ = new BehaviorSubject<boolean>(false);
    /** The operator can compare columns, whatever the select offers. */
    operatorComparesColumns$ = new BehaviorSubject<boolean>(false);

    readonly attributeValue = input.required<string>();
    /** The type of the column, as Dataverse names it (see AttributeType). */
    readonly attributeType = input.required<string>();
    readonly nodeId = input.required<string>();
    /** The errors of the condition. The value field of another operator is a new field: its error waits for the user to leave it. */
    readonly errors = input.required<FormErrors>();

    /** The single value input: neither the operator takes several values nor none. */
    showValueInput$ = new BehaviorSubject<boolean>(true);

    /** The operator of the node. Everything the form shows follows it, also when something else changes the node. */
    operator: string | null = null;

    /** The operators of the select: those of the attribute, by its type, its targets (a lookup), the hierarchy of its table (an id) or what its date holds. */
    operators: UiInputProperty[] = [];

    private targets: readonly string[] | undefined;
    private hierarchyKeys: readonly string[] | undefined;
    /** The column holds a day, not a time. Undefined while the metadata is not loaded. */
    protected dateOnly: boolean | undefined;

    ngOnInit() {
        this.node = new NodeBinding(this.store, this.nodeId(), this.destroyRef);
        this.showOperators();
        this.initializeForm();
        this.followMetadata();
    }

    private showOperators() {
        this.operators = FilterStaticData.operatorOptions(this.attributeType(), {
            name: this.attributeValue(), targets: this.targets, hierarchyKeys: this.hierarchyKeys, dateOnly: this.dateOnly
        });
        this.updateCompareAvailability(this.operator);
    }

    private updateCompareAvailability(operator: string | null) {
        const compares = comparesColumns(operator ?? '');
        this.operatorComparesColumns$.next(compares);
        this.canCompare$.next(compares && this.operators.some(option => option.value === operator));
    }

    // Only the list changes: the node, the controls and the value stay as they are, also for an operator the new list does not have
    private followMetadata() {
        const type = this.attributeType();
        const column = this.attributeValue().toLowerCase();
        if (type === AttributeType.LOOKUP || type === AttributeType.CUSTOMER) {
            this.followOperatorFacts(
                (entityName, loading) => this.attributeService.getLookupTargets(entityName, loading).pipe(map(targets => targets[column])),
                targets => this.targets = targets);
        } else if (type === AttributeType.UNIQUE_IDENTIFIER) {
            this.followOperatorFacts(
                (entityName, loading) => this.attributeService.getHierarchyKeys(entityName, loading),
                hierarchyKeys => this.hierarchyKeys = hierarchyKeys);
        } else if (type === AttributeType.DATE_TIME) {
            this.followOperatorFacts(
                (entityName, loading) => this.attributeService.getDateColumns(entityName, loading).pipe(map(columns => columns && isDateOnly(columns[column]))),
                dateOnly => this.dateOnly = dateOnly);
        }
    }

    private followOperatorFacts<T>(load: (entityName: string, loading?: Subject<boolean>) => Observable<T>, keep: (facts: T | undefined) => void) {
        columnOwnerMetadata$<T | undefined>(this.checks, this.store.tree$, this.nodeId(), {
            load,
            empty: undefined,
            retryOn$: this.attributeService.changes$
        }).pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(facts => {
                keep(facts);
                this.showOperators();
                this.cdr.markForCheck();
            });
    }

    protected initializeForm() {
        // Before every subscriber below: nothing is written before the answer
        this.unparsedEdits.guardControls(this.operatorFormControl, this.valueFormControl, this.compareControl);
        this.bindControls();
        this.followNode();
    }

    /** What the inputs show for the operator of the node. */
    protected showInputs(operator: string | null) {
        this.showMultiValueInput$.next(this.isMultiValueOperator(operator));
        this.showValueInput$.next(!this.isMultiValueOperator(operator) && !FilterStaticData.isValuelessOperator(operator ?? ''));
        this.updateCompareAvailability(operator);
    }

    // The controls follow the node, and each change of the user is one command: it also removes what does not fit
    private bindControls() {
        const id = this.nodeId();
        this.node.follow(this.operatorFormControl, AttributeNames.conditionOperator, { changeDetector: this.cdr });
        this.node.follow(this.valueFormControl, AttributeNames.conditionValue, { changeDetector: this.cdr });

        this.operatorFormControl.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(operator => {
            if (operator === undefined) return;

            this.node.dispatch(setOperator(id, operator ?? ''));
            this.errors().field(AttributeNames.conditionValue).reset();
            this.errors().field(VALUES_FIELD).reset();
        });

        // Values of multi-value operators are value nodes, written by the multi-value input
        this.valueFormControl.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(value => {
            if (value !== undefined && !this.isMultiValueOperator(this.operator)) {
                this.node.dispatch(setAttribute(id, AttributeNames.conditionValue, String(value ?? '')));
            }
        });

        this.compareControl.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(mode => {
            this.node.dispatch(setCompareMode(id, mode === 'column' ? 'column' : 'value'));
            this.errors().field(AttributeNames.conditionValue).reset();
            this.errors().field(AttributeNames.conditionValueOf).reset();
        });
    }

    private followNode() {
        const node$ = this.store.node$(this.nodeId());

        node$.pipe(map(node => attributeValue(node, AttributeNames.conditionOperator) ?? null), distinctUntilChanged(), takeUntilDestroyed(this.destroyRef))
            .subscribe(operator => {
                this.operator = operator;
                this.showInputs(operator);
                this.cdr.markForCheck();
            });

        node$.pipe(map(node => attributeValue(node, AttributeNames.conditionValueOf) !== undefined), distinctUntilChanged(), takeUntilDestroyed(this.destroyRef))
            .subscribe(hasColumn => {
                this.columnMode$.next(hasColumn);
                this.compareControl.setValue(hasColumn ? 'column' : 'value', { emitEvent: false });
                this.cdr.markForCheck();
            });

        // `valueof` has a field only while the Column mode shows one: the operator takes a single value
        combineLatest([this.columnMode$, this.showValueInput$]).pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(([columnMode, singleValue]) => this.errors().setPlaced([AttributeNames.conditionValueOf], columnMode && singleValue));
    }

    /** The clear button of the Column field, when the operator takes no column: Value comes back and takes the focus the button had. */
    leaveColumnMode(valueInputId: string) {
        this.compareControl.setValue('value');
        afterNextRender(() => focusKeepingListClosed(document.getElementById(valueInputId)), { injector: this.focusInjector });
    }

    // Check if the operator is a multi-value operator
    protected isMultiValueOperator(operatorValue: string | null): boolean {
        return FilterStaticData.isMultiValueOperator(operatorValue ?? '');
    }
}
