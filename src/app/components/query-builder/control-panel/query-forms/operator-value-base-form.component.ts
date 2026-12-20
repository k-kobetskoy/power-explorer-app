import { OnInit, Component, ChangeDetectionStrategy, ChangeDetectorRef, DestroyRef, inject, input } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl } from '@angular/forms';
import { BehaviorSubject, Observable, Subject } from 'rxjs';
import { map } from 'rxjs/operators';
import { AttributeNames } from 'src/app/components/query-builder/models/constants/attribute-names';
import { UiInputProperty } from '../../models/abstract/ui-input-property';
import { AttributeData } from '../../models/constants/attribute-data';
import { AttributeType } from '../../models/constants/dataverse/attribute-types';
import { FilterStaticData } from '../../models/constants/ui/filter-static-data';
import { QueryNode } from '../../models/query-node';
import { MultiValueNodesService } from '../../services/multi-value-nodes.service';
import { bindControlToAttribute } from './helpers/attribute-binding';
import { FormErrors } from './shared/form-errors';
import { VALUES_FIELD } from '../../models/node-errors';
import { UnparsedEditsService } from '../../services/unparsed-edits.service';
import { AttributeEntityService, isDateOnly } from '../../services/entity-services/attribute-entity.service';
import { conditionEntityMetadata$ } from './helpers/entity-metadata';

/**
 * The operator and the value of a condition for one attribute. The form lives as long as the node and
 * the attribute do: a node or an attribute that changes gets a new form.
 */
@Component({
    template: '', changeDetection: ChangeDetectionStrategy.OnPush,
    standalone: false
})
export class OperatorValueBaseFormComponent implements OnInit {
    protected multiValueNodesService = inject(MultiValueNodesService);
    protected destroyRef = inject(DestroyRef);
    protected cdr = inject(ChangeDetectorRef);
    private unparsedEdits = inject(UnparsedEditsService);
    private attributeService = inject(AttributeEntityService);

    operatorFormControl = new FormControl('');
    valueFormControl = new FormControl('');

    showMultiValueInput$ = new BehaviorSubject<boolean>(false);

    readonly attributeValue = input<string>(undefined);
    /** The type of the column, as Dataverse names it (see AttributeType). */
    readonly attributeType = input<string>(undefined);
    readonly selectedNode = input<QueryNode>(undefined);
    /** The errors of the condition. The value field of another operator is a new field: its error waits for the user to leave it. */
    readonly errors = input.required<FormErrors>();

    /** The single value input: neither the operator takes several values nor none. */
    showValueInput$ = new BehaviorSubject<boolean>(true);

    /** The operators of the select: those of the attribute, by its type, its targets (a lookup), the hierarchy of its table (an id) or what its date holds. */
    operators: UiInputProperty[] = [];

    private targets: readonly string[] | undefined;
    private hierarchyKeys: readonly string[] | undefined;
    /** The column holds a day, not a time. Undefined while the metadata is not loaded. */
    protected dateOnly: boolean | undefined;

    ngOnInit() {
        this.showOperators();
        this.initializeForm();
        this.followMetadata();
    }

    private showOperators() {
        this.operators = FilterStaticData.operatorOptions(this.attributeType(), {
            name: this.attributeValue(), targets: this.targets, hierarchyKeys: this.hierarchyKeys, dateOnly: this.dateOnly
        });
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

    private followOperatorFacts<T>(load: (entityName: string, loading?: Subject<boolean>) => Observable<T>, keep: (facts: T) => void) {
        conditionEntityMetadata$<T>(this.selectedNode(), {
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
        this.setupBindings();

        this.updateInputs(this.operatorFormControl.value);
    }

    private updateInputs(operator: string) {
        this.showMultiValueInput$.next(this.isMultiValueOperator(operator));
        this.showValueInput$.next(!this.isMultiValueOperator(operator) && !FilterStaticData.isValuelessOperator(operator));
    }

    private setupBindings() {
        const selectedNode = this.selectedNode();
        // Before every subscriber below: the operator removes values, which must not happen before the answer
        this.unparsedEdits.guardControls(this.operatorFormControl, this.valueFormControl);

        bindControlToAttribute(this.operatorFormControl, selectedNode, AttributeData.Condition.Operator, this.destroyRef, {
            canWrite: value => value !== undefined,
            changeDetector: this.cdr
        });

        // Values of multi-value operators are value nodes, written by the multi-value input
        bindControlToAttribute(this.valueFormControl, selectedNode, AttributeData.Condition.Value, this.destroyRef, {
            canWrite: value => value !== undefined && !this.isMultiValueOperator(this.operatorFormControl.value),
            changeDetector: this.cdr
        });

        // Subscribed after the binding above: the node already has the new operator
        this.operatorFormControl.valueChanges
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(operator => {
                if (operator === undefined) return;

                this.adjustValuesToOperator(operator);
                this.updateInputs(operator);
                this.errors().field(AttributeData.Condition.Value.EditorName).reset();
                this.errors().field(VALUES_FIELD).reset();
            });
    }

    // Leaves in the node only the kind of value the operator takes
    private adjustValuesToOperator(operator: string) {
        if (this.isMultiValueOperator(operator)) {
            this.selectedNode().removeAttribute(AttributeNames.conditionValue);
            return;
        }

        const selectedNode = this.selectedNode();
        this.multiValueNodesService.clearValueNodes(selectedNode);

        if (FilterStaticData.isValuelessOperator(operator)) {
            selectedNode.removeAttribute(AttributeNames.conditionValue);
        } else if (!selectedNode.findAttribute(AttributeData.Condition.Value.EditorName)) {
            selectedNode.setAttribute(AttributeData.Condition.Value, '');
        }
    }

    // Check if the operator is a multi-value operator
    protected isMultiValueOperator(operatorValue: string): boolean {
        return FilterStaticData.isMultiValueOperator(operatorValue);
    }
}
