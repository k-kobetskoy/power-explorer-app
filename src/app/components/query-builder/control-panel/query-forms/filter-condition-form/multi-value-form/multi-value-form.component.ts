import { FloatFieldComponent } from '../../../../../shared/float-field/float-field.component';

import { ChangeDetectionStrategy, ChangeDetectorRef, Component, DestroyRef, ElementRef, Injector, OnInit, ViewChild, afterNextRender, effect, inject, input, untracked, viewChild } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { provideIcons } from '@ng-icons/core';
import { lucideSearch } from '@ng-icons/lucide';
import { Observable, combineLatest, defer, of } from 'rxjs';
import { distinctUntilChanged, map, shareReplay, switchMap } from 'rxjs/operators';
import { AttributeNames } from '../../../../models/constants/attribute-names';
import { recordIdOf } from '../../../../models/constants/value-format';
import { ModelNode, attributeValue } from '../../../../core/model-node';
import { NamedRecord, RecordService } from '../../../../services/entity-services/record.service';
import { RecordColumn } from '../record-picker/record-column';
import { RecordPickerComponent } from '../record-picker/record-picker.component';
import { RecordPick } from '../record-picker/record-search.component';
import { addValues, removeValues, setPairValue, setPairValues, textOf, trimPair, valueNodesOf } from '../../../../core/condition-commands';
import { QueryStore } from '../../../../store/query-store';
import { NodeBinding } from '../../helpers/node-binding';
import { AddValuesResult, isPastedList, splitPastedList, splitTypedValues } from '../../../../services/multi-value-nodes.service';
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
import { clearAndFocus, returnFocusToAfterQuestion } from '../../helpers/clear-field';
import { ChipRemoval, ValueChip, ValueChipsComponent } from './value-chips.component';

interface ValueRows {
  chips: ValueChip[];
  /** The values after the first two. Only the operators with exactly two values show them apart. */
  extras: ValueChip[];
  /** The record ids among the values, as the search marks them. */
  ids: ReadonlySet<string>;
}

/** The number of values of the operators that take a pair. */
const PAIR_SIZE = 2;

/**
 * Input for the values of In, Between and the like; each value becomes a value node of the condition.
 * The values show as chips, except for the operators with exactly two values: they have a field for each value,
 * and the values beyond the second show as chips.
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
        RecordPickerComponent,
        ValueChipsComponent
    ],
    providers: [provideIcons({ lucideSearch })],
    selector: 'app-multi-value-form',
    templateUrl: './multi-value-form.component.html',
    styleUrls: ['./multi-value-form.component.css'],
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class MultiValueFormComponent implements OnInit {
    private store = inject(QueryStore);
    private unparsedEdits = inject(UnparsedEditsService);
    private cdr = inject(ChangeDetectorRef);
    private injector = inject(Injector);
    private destroyRef = inject(DestroyRef);
    private recordService = inject(RecordService);

    /** The id of the condition. */
    readonly nodeId = input.required<string>();
    readonly errors = input.required<FormErrors>();
    readonly operator = input<string | null>();
    /** Replaces the hint under the field and stays when an error shows: the reason the values are typed. */
    readonly note = input<string>();
    /** The records the values can be picked from. Null: the values are only typed. */
    readonly records = input<RecordColumn | null>(null);

    @ViewChild('group') private group: ElementRef<HTMLElement>;
    readonly picker = viewChild(RecordPickerComponent);
    private readonly valuesBox = viewChild('valuesBox', { read: ElementRef<HTMLElement> });

    multiValueControl = new FormControl('');
    readonly firstControl = new FormControl('');
    readonly secondControl = new FormControl('');
    readonly clearAndFocus = clearAndFocus;
    readonly firstId = 'multi-value-first';
    readonly secondId = 'multi-value-second';

    /** What the last add did, shown next to the count until the values change. */
    summary: { text: string; count: number } | null = null;
    /** A paste of more than two values was refused: the hint says so until the next change. */
    pasteRefused = false;
    /** Read by screen readers: the live region is always in the page. */
    announcement = '';

    /** The value nodes of the condition, as the state has them now. */
    private readonly values$: Observable<ModelNode[]> = defer(() => this.store.node$(this.nodeId())).pipe(
        map(node => node.children.filter(child => child.tag === 'value')),
        distinctUntilChanged((previous, next) => previous.length === next.length && previous.every((value, index) => value === next[index]))
    );

    /** The records of the values whose names are known, by id. */
    private readonly named$: Observable<ReadonlyMap<string, NamedRecord>> = defer(() => combineLatest([this.records$, this.values$])).pipe(
        switchMap(([column, values]) => {
            if (column?.state !== 'ready') return of(new Map<string, NamedRecord>());

            const wanted = values.flatMap(value => {
                const id = recordIdOf(textOf(value));
                return id ? [{ id, uitype: attributeValue(value, AttributeNames.uiType) }] : [];
            });
            return this.recordService.namesOf(column.tables, wanted);
        })
    );

    /** The names of the chips, as they are shown now. */
    private named: ReadonlyMap<string, NamedRecord> = new Map();

    readonly rows$: Observable<ValueRows> = defer(() => combineLatest([this.values$, this.named$])).pipe(
        map(([values, named]) => {
            this.named = named;
            const chips = values.map(value => this.chipOf(value, named));
            const ids = new Set(values.flatMap(value => recordIdOf(textOf(value)) ?? []));
            return { chips, extras: chips.slice(PAIR_SIZE), ids };
        })
    );

    private node: NodeBinding;
    /** Set by a change in a field of the pair; the empty values at the end go when the user leaves the group. */
    private pairEdited = false;
    /** The last change of the pair was a clear button: the trim on leaving then belongs to its Undo step. */
    emptiedByClearButton = false;

    private readonly records$ = toObservable(this.records);

    constructor() {
        this.unparsedEdits.guardControls(this.multiValueControl, this.firstControl, this.secondControl);

        this.firstControl.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(text => this.write(0, text ?? ''));
        this.secondControl.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(text => this.write(1, text ?? ''));

        // The fields of a pair appear when the operator becomes one with two values
        effect(() => {
            this.operator();
            untracked(() => this.showPair(this.values()));
        });
    }

    ngOnInit(): void {
        this.node = new NodeBinding(this.store, this.nodeId(), this.destroyRef);
        this.values$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(values => this.showPair(values));
    }

    /** The labels of the two fields: the fiscal operators take a period and a year. */
    pairLabels(): { first: string; second: string } {
        return this.operator()?.includes('fiscal') ? { first: 'Period', second: 'Year' } : { first: 'From', second: 'To' };
    }

    /** Only an empty field shows the error, and none while there are values beyond the pair. */
    isInvalid(control: FormControl, message: string | null, extraCount: number): boolean {
        return !!message && extraCount === 0 && !control.value;
    }

    /** The one place that tells the views apart: the operators with exactly two values have a field for each value. */
    showsChips(): boolean {
        return !FilterStaticData.isTwoValueOperator(this.operator() ?? '');
    }

    onMultiValueBlur(event: FocusEvent): void {
        // A move to the search is a part of the typing: what is typed goes there or waits
        if (!this.isSearchElement(event.relatedTarget)) {
            this.addTyped();
        }
    }

    onMultiValueEnter(event: Event): void {
        event.preventDefault();
        const name = this.records() ? this.typedName() : undefined;
        if (name) {
            this.searchFor(name);
        } else {
            this.addTyped();
        }
    }

    onSearchKey(event: KeyboardEvent): void {
        if (this.records() && event.key === 'ArrowDown' && event.altKey) {
            event.preventDefault();
            this.toggleSearch();
        }
    }

    toggleSearch(): void {
        if (this.picker()!.isOpen) {
            this.picker()!.dismiss();
            return;
        }

        const name = this.typedName();
        if (name) {
            this.searchFor(name);
            return;
        }

        this.addTyped();
        if (!this.unparsedEdits.asking) {
            this.picker()!.open(this.valuesBox()!.nativeElement);
        }
    }

    onRecordPicked(column: RecordColumn, { table, record }: RecordPick): void {
        this.recordService.remember(column.key, table, record);
        const chosen = this.values().filter(value => recordIdOf(textOf(value)) === record.id);
        this.node.dispatch(chosen.length
            ? removeValues(this.nodeId(), chosen.map(value => value.id))
            : addValues(this.nodeId(), [record.id]));
        this.errors().field(VALUES_FIELD).reset();
    }

    focusField(): void {
        this.fieldElement()?.focus();
    }

    onSearchClosed(): void {
        // The popover reports late, when the focus is already where it went
        if (!this.group.nativeElement.contains(document.activeElement)) {
            this.errors().field(VALUES_FIELD).leave();
        }
    }

    /** The one typed value that is not an id: a name to search for. */
    private typedName(): string | undefined {
        const typed = splitTypedValues(this.multiValueControl.value ?? '');
        return typed.length === 1 && !recordIdOf(typed[0]) ? typed[0] : undefined;
    }

    private searchFor(name: string): void {
        this.multiValueControl.setValue('', { emitEvent: false });
        this.picker()!.open(this.valuesBox()!.nativeElement, name);
    }

    private isSearchElement(target: EventTarget | null): boolean {
        return target instanceof Element && !!target.closest('[data-record-picker], [data-record-search]');
    }

    private chipOf(value: ModelNode, named: ReadonlyMap<string, NamedRecord>): ValueChip {
        const text = textOf(value);
        const id = recordIdOf(text);
        const record = id ? named.get(id) : undefined;
        if (!id || !record) {
            return { id: value.id, text };
        }

        const name = record.name || 'No name';
        return { id: value.id, text: name, code: id.slice(0, 8), tip: [name, record.table.label, id], standIn: !record.name };
    }

    onPaste(event: ClipboardEvent): void {
        const text = event.clipboardData?.getData('text') ?? '';
        if (!isPastedList(text)) {
            return;
        }

        event.preventDefault();
        this.unparsedEdits.run(() => this.reportAdded(this.add(splitPastedList(text))));
    }

    onRemoved(removal: ChipRemoval): void {
        const id = removal.id as string;
        const values = this.values();
        const removed = values.find(value => value.id === id);
        const stored = removed ? textOf(removed) : '';
        const text = this.named.get(recordIdOf(stored) ?? '')?.name || stored;
        const left = values.length - 1;
        // The mouse leaves the focus where it is. From the keyboard it goes to the next chip, or to the field when there is none
        const focusTarget = removal.viaKeyboard ? removal.focusNext ?? this.fieldElement() : null;

        this.change(focusTarget, () => {
            this.node.dispatch(removeValues(this.nodeId(), [id]));
            this.announce(`Removed ${text === '' ? 'empty value' : text}. ${left} ${left === 1 ? 'value' : 'values'} left.`);
        });
    }

    onPairPaste(event: ClipboardEvent): void {
        const text = event.clipboardData?.getData('text') ?? '';
        const lines = isPastedList(text) ? splitPastedList(text) : [];
        // One value goes in as usual
        if (lines.length < PAIR_SIZE) {
            return;
        }

        event.preventDefault();
        if (lines.length > PAIR_SIZE) {
            this.pasteRefused = true;
            this.announce('Paste one or two values.');
            return;
        }

        this.pasteRefused = false;
        this.unparsedEdits.run(() => {
            this.node.dispatch(setPairValues(this.nodeId(), lines));
            this.pairEdited = true;
            this.announce('2 values pasted.');
        });
    }

    removeAll(): void {
        this.removeValueNodes(this.values(), 'All values removed.');
    }

    removeExtras(): void {
        this.removeValueNodes(this.values().slice(PAIR_SIZE), 'Extra values removed.');
    }

    private removeValueNodes(values: ModelNode[], message: string): void {
        this.change(this.fieldElement(), () => {
            this.node.dispatch(removeValues(this.nodeId(), values.map(value => value.id)));
            this.announce(message);
        });
    }

    /** Leaving the group (the field, the chips, Remove all) is leaving the field; a move inside it is not. */
    onGroupFocusOut(event: FocusEvent): void {
        const group = event.currentTarget as HTMLElement;
        if (event.relatedTarget && group.contains(event.relatedTarget as Node) || this.isSearchElement(event.relatedTarget)) {
            return;
        }

        // The field may have left its text behind for the search button
        if (this.records()) {
            this.addTyped();
        }

        this.pasteRefused = false;
        if (!this.showsChips()) {
            this.trimEmptyTail();
        }
        this.errors().field(VALUES_FIELD).leave(event);
    }

    /** The value of one field goes into its value node. */
    private write(index: number, text: string): void {
        this.node.dispatch(setPairValue(this.nodeId(), index, text));
        this.pairEdited = true;
    }

    // Values beyond the pair are left alone: they are shown as they are, and the user decides what goes
    private trimEmptyTail(): void {
        if (!this.pairEdited) {
            return;
        }

        this.pairEdited = false;
        this.node.dispatch(trimPair(this.nodeId()), { onLeave: this.emptiedByClearButton });
    }

    private showPair(values: ModelNode[]): void {
        if (this.showsChips()) {
            return;
        }

        const texts = [0, 1].map(index => values[index] ? textOf(values[index]) : '');
        [this.firstControl, this.secondControl].forEach((control, index) => {
            if (control.value !== texts[index]) {
                control.setValue(texts[index], { emitEvent: false });
            }
        });
        this.cdr.markForCheck();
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

            const result = this.add(splitTypedValues(text));
            this.multiValueControl.setValue('', { emitEvent: false });
            this.reportAdded(result);
        });
    }

    // Counted from the state: `after` of a command does not run when all values were in the list already
    private add(values: string[]): AddValuesResult {
        const before = this.rowCount();
        this.node.dispatch(addValues(this.nodeId(), values));
        const added = this.rowCount() - before;
        return { added, duplicates: values.length - added };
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

    private values(): ModelNode[] {
        return valueNodesOf(this.store.state, this.nodeId());
    }

    private rowCount(): number {
        return this.values().length;
    }

    private fieldElement(): HTMLElement | null {
        return document.getElementById(this.showsChips() ? 'multi-values' : this.firstId);
    }
}
