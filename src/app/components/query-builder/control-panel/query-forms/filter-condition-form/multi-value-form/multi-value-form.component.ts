import { FloatFieldComponent } from '../../../../../shared/float-field/float-field.component';

import { ChangeDetectionStrategy, ChangeDetectorRef, Component, ElementRef, Injector, ViewChild, afterNextRender, inject, input } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { Observable } from 'rxjs';
import { map, startWith } from 'rxjs/operators';
import { QueryNode } from '../../../../models/query-node';
import { AddValuesResult, MultiValueNodesService, isPastedList } from '../../../../services/multi-value-nodes.service';
import { NodeTreeService } from '../../../../services/node-tree.service';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { NgIcon } from '@ng-icons/core';
import { HlmInputGroupImports } from '@spartan-ng/helm/input-group';
import { AsyncPipe, NgTemplateOutlet } from '@angular/common';
import { FieldErrorComponent } from '../../shared/field-error.component';
import { FieldErrorsDirective } from '../../shared/field-errors.directive';
import { FormErrors } from '../../shared/form-errors';
import { UnparsedEditsService } from '../../../../services/unparsed-edits.service';
import { FilterStaticData } from '../../../../models/constants/ui/filter-static-data';
import { VALUES_FIELD } from '../../../../models/node-errors';
import { returnFocusToAfterQuestion } from '../../helpers/clear-field';
import { ChipRemoval, ValueChip, ValueChipsComponent } from './value-chips.component';

interface ValueRows {
  chips: ValueChip[];
}

/**
 * Input for the values of In, Between and the like; each value becomes a value node of the condition.
 * The values show as chips, except for the operators with exactly two values, which keep the plain field.
 * What the parent puts inside shows under the hint, in the group that decides when the error shows.
 */
@Component({
    imports: [
        AsyncPipe,
        FieldErrorComponent,
        FieldErrorsDirective,
        FloatFieldComponent,
        NgIcon,
        NgTemplateOutlet,
        HlmInputGroupImports,
        HlmButtonImports,
        ReactiveFormsModule,
        ValueChipsComponent
    ],
    selector: 'app-multi-value-form',
    templateUrl: './multi-value-form.component.html',
    styleUrls: ['./multi-value-form.component.css'],
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class MultiValueFormComponent {
    private multiValueNodesService = inject(MultiValueNodesService);
    private nodeTree = inject(NodeTreeService);
    private unparsedEdits = inject(UnparsedEditsService);
    private cdr = inject(ChangeDetectorRef);
    private injector = inject(Injector);

    readonly selectedNode = input<QueryNode>(undefined);
    readonly errors = input.required<FormErrors>();
    readonly operator = input<string>(undefined);
    /** Replaces the hint under the field and stays when an error shows: the reason the values are typed. */
    readonly note = input<string>(undefined);

    @ViewChild('group') private group: ElementRef<HTMLElement>;

    multiValueControl = new FormControl('');

    /** What the last add did, shown next to the count until the values change. */
    summary: { text: string; count: number } = null;
    /** Read by screen readers: the live region is always in the page. */
    announcement = '';

    /** The values of the condition, as the tree has them now. */
    readonly rows$: Observable<ValueRows> = this.nodeTree.treeChanged$.pipe(
        startWith(undefined),
        map(() => ({
            chips: this.multiValueNodesService.getValueNodes(this.selectedNode())
                .map(node => ({ id: node, text: this.multiValueNodesService.valueOf(node) }))
        }))
    );

    constructor() {
        this.unparsedEdits.guardControls(this.multiValueControl);
    }

    /** The one place that tells the views apart: the operators with exactly two values keep the plain field. */
    showsChips(): boolean {
        return !FilterStaticData.isTwoValueOperator(this.operator());
    }

    onMultiValueBlur(): void {
        this.addTyped();
    }

    onMultiValueEnter(event: Event): void {
        event.preventDefault();
        this.addTyped();
    }

    onPaste(event: ClipboardEvent): void {
        const text = event.clipboardData?.getData('text') ?? '';
        if (!isPastedList(text)) {
            return;
        }

        event.preventDefault();
        this.unparsedEdits.run(() => this.reportAdded(this.multiValueNodesService.processPastedList(this.selectedNode(), text)));
    }

    onRemoved(removal: ChipRemoval): void {
        const node = removal.id as QueryNode;
        const text = this.multiValueNodesService.valueOf(node);
        const left = this.rowCount() - 1;
        // The mouse leaves the focus where it is. From the keyboard it goes to the next chip, or to the field when there is none
        const focusTarget = removal.viaKeyboard ? removal.focusNext ?? this.fieldElement() : null;

        this.change(focusTarget, () => {
            this.nodeTree.removeNodes([node]);
            this.announce(`Removed ${text === '' ? 'empty value' : text}. ${left} ${left === 1 ? 'value' : 'values'} left.`);
        });
    }

    removeAll(): void {
        const nodes = this.multiValueNodesService.getValueNodes(this.selectedNode());

        this.change(this.fieldElement(), () => {
            this.nodeTree.removeNodes(nodes);
            this.announce('All values removed.');
        });
    }

    /** Leaving the group (the field, the chips, Remove all) is leaving the field; a move inside it is not. */
    onGroupFocusOut(event: FocusEvent): void {
        if (this.showsChips()) {
            this.errors().field(VALUES_FIELD).leave(event);
        }
    }

    // The field is emptied together with the add: after "Cancel" the typed text stays. The action reads the field when it
    // runs, so a second call that waits for the same answer finds it empty and adds nothing
    private addTyped(): void {
        if (!this.multiValueControl.value?.trim()) {
            return;
        }

        this.unparsedEdits.run(() => {
            const text = this.multiValueControl.value;
            if (!text?.trim()) {
                return;
            }

            const result = this.multiValueNodesService.processMultiValues(this.selectedNode(), text);
            this.multiValueControl.setValue('', { emitEvent: false });
            this.reportAdded(result);
        });
    }

    /** A removal: the error waits for the user to leave the group, unless the user is not in it. */
    private change(focusTarget: HTMLElement | null, removal: () => void): void {
        const inside = !!this.group?.nativeElement.contains(document.activeElement);

        returnFocusToAfterQuestion(focusTarget, () => this.unparsedEdits.run(() => {
            removal();
            focusTarget?.focus();
            // A chip that was hidden until now can take the focus only after it is drawn
            if (focusTarget) {
                afterNextRender(() => focusTarget.focus(), { injector: this.injector });
            }

            if (inside) {
                this.errors().field(VALUES_FIELD).reset();
            } else {
                this.errors().field(VALUES_FIELD).leave();
            }
            this.cdr.markForCheck();
        }));
    }

    private reportAdded(result: AddValuesResult): void {
        if (result.added + result.duplicates === 0) {
            return;
        }

        const already = `${result.duplicates} already in the list`;
        const text = result.added === 0 ? `Nothing added: ${already}` : result.duplicates ? `${result.added} added, ${already}` : `${result.added} added`;
        this.summary = { text, count: this.rowCount() };
        this.announce(`${text}.`);
    }

    private announce(text: string): void {
        this.announcement = text;
        this.cdr.markForCheck();
    }

    private rowCount(): number {
        return this.multiValueNodesService.getValueNodes(this.selectedNode()).length;
    }

    private fieldElement(): HTMLElement | null {
        return document.getElementById('multi-values');
    }
}
