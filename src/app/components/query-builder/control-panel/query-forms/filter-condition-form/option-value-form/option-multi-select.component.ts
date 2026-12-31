import { ChangeDetectionStrategy, ChangeDetectorRef, Component, DestroyRef, ElementRef, Injector, OnInit, afterNextRender, inject, input, output, viewChild } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideX } from '@ng-icons/lucide';
import { BrnSelectMultiple } from '@spartan-ng/brain/select';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { HlmSelectImports } from '@spartan-ng/helm/select';
import { HlmSpinner } from '@spartan-ng/helm/spinner';
import { merge } from 'rxjs';
import { FloatFieldComponent } from '../../../../../shared/float-field/float-field.component';
import { VALUES_FIELD } from '../../../../models/node-errors';
import { removeValues, textOf, toggleOptionValues, valueNodesOf } from '../../../../core/condition-commands';
import { ModelNode } from '../../../../core/model-node';
import { QueryStore } from '../../../../store/query-store';
import { UnparsedEditsService } from '../../../../services/unparsed-edits.service';
import { focusKeepingListClosed, returnFocusToAfterQuestion } from '../../helpers/clear-field';
import { NodeBinding } from '../../helpers/node-binding';
import { OptionLabelPipe, SelectOption, sameBooleanOptionValue, sameOptionValue } from '../../helpers/option-label.pipe';
import { FieldErrorComponent } from '../../shared/field-error.component';
import { FieldErrorsDirective } from '../../shared/field-errors.directive';
import { FormErrors } from '../../shared/form-errors';
import { ChipRemoval, ValueChip, ValueChipsComponent } from '../multi-value-form/value-chips.component';
import type { OptionSource } from './option-value-form.component';
import { CenterHighlightedOptionDirective } from '../../helpers/center-highlighted-option.directive';

const NOT_IN_LIST = 'not in the list';

/** What the form shows of the values of the condition. */
interface Choice {
  chips: ValueChip[];
  /** The values of the options that the condition has, as the list checks them. */
  checked: string[];
  /** The values that are not empty: those of the options and those that are not in the list. */
  count: number;
}

/**
 * The values of In and Not In picked from the options of the column: a list with checks, and a chip for each value node.
 * A check adds a value node with the code of the option, an uncheck removes the nodes of that option. Nothing else is touched.
 */
@Component({
  selector: 'app-option-multi-select',
  imports: [
    FieldErrorComponent,
    FieldErrorsDirective,
    FloatFieldComponent,
    NgIcon,
    HlmButtonImports,
    HlmSelectImports,
    HlmSpinner,
    OptionLabelPipe,
    CenterHighlightedOptionDirective,
    ReactiveFormsModule,
    ValueChipsComponent
  ],
  providers: [provideIcons({ lucideX })],
  templateUrl: './option-multi-select.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class OptionMultiSelectComponent implements OnInit {
  private readonly store = inject(QueryStore);
  private readonly unparsedEdits = inject(UnparsedEditsService);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);

  /** The id of the condition. */
  readonly nodeId = input.required<string>();
  readonly errors = input.required<FormErrors>();
  readonly source = input.required<OptionSource>();
  readonly options = input<SelectOption[], SelectOption[] | null>([], { transform: options => options ?? [] });
  readonly loading = input(false);
  /** The user wants to type the codes. */
  readonly enterCodes = output<void>();

  private readonly group = viewChild<ElementRef<HTMLElement>>('group');
  private readonly select = viewChild(BrnSelectMultiple);

  readonly selection = new FormControl<string[]>([]);
  /** The list holds the values of the options themselves, so they are compared as text. */
  readonly sameValue = sameOptionValue;
  choice: Choice = { chips: [], checked: [], count: 0 };
  /** Read by screen readers: the live region is always in the page. */
  announcement = '';

  private node: NodeBinding;

  constructor() {
    // Before the subscriber below: the question about unparsed edits holds the check back, and Cancel shows the tree again
    this.unparsedEdits.guardControl(this.selection);
    this.selection.valueChanges.pipe(takeUntilDestroyed()).subscribe(values => this.applyDifference(values ?? []));

    merge(toObservable(this.options), toObservable(this.loading))
      .pipe(takeUntilDestroyed()).subscribe(() => this.refresh());
    this.unparsedEdits.questionOpened$.pipe(takeUntilDestroyed()).subscribe(() => this.select()?.close());
  }

  ngOnInit(): void {
    this.node = new NodeBinding(this.store, this.nodeId(), this.destroyRef);
    this.store.node$(this.nodeId()).pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.refresh());
  }

  get triggerId(): string {
    return `${this.source()}-values`;
  }

  /** How a value of the query is matched to an option: a Boolean also takes `true` and `false`. */
  private get matches() {
    return this.source() === 'boolean' ? sameBooleanOptionValue : sameOptionValue;
  }

  optionLabel(option: SelectOption): string {
    return option.label ?? option.name ?? String(option.value);
  }

  /** The listbox of the brain select has no `aria-multiselectable`, and the files of the UI library are not edited. */
  onListState(state: unknown): void {
    if (state !== 'open') {
      return;
    }

    afterNextRender(() => {
      const listId = document.getElementById(this.triggerId)?.getAttribute('aria-controls');
      if (listId) {
        document.getElementById(listId)?.setAttribute('aria-multiselectable', 'true');
      }
    }, { injector: this.injector });
  }

  onGroupFocusOut(event: FocusEvent): void {
    this.errors().field(VALUES_FIELD).leave(event);
  }

  onRemoved(removal: ChipRemoval): void {
    const id = removal.id as string;
    const values = this.values();
    const removed = values.find(value => value.id === id);
    const text = removed ? textOf(removed) : '';
    const left = values.length - 1;
    // The mouse leaves the focus where it is. From the keyboard it goes to the next chip, or to the field when there is none
    const focusTarget = removal.viaKeyboard ? removal.focusNext ?? this.trigger() : null;

    this.change(focusTarget, () => {
      this.node.dispatch(removeValues(this.nodeId(), [id]));
      this.announcement = `Removed ${text === '' ? 'empty value' : text}. ${left} ${left === 1 ? 'value' : 'values'} left.`;
    });
  }

  removeAll(): void {
    const ids = this.values().map(value => value.id);

    this.change(this.trigger(), () => {
      this.node.dispatch(removeValues(this.nodeId(), ids));
      this.announcement = 'All values removed.';
    });
  }

  private values(): ModelNode[] {
    return valueNodesOf(this.store.state, this.nodeId());
  }

  private refresh(): void {
    this.choice = this.build();

    const shown = this.selection.value ?? [];
    if (shown.length !== this.choice.checked.length || shown.some((value, index) => value !== this.choice.checked[index])) {
      this.selection.setValue(this.choice.checked, { emitEvent: false });
    }

    this.cdr.markForCheck();
  }

  private build(): Choice {
    const options = this.options();
    const matches = this.matches;
    const nodes = this.values();
    const known = options.length > 0 && !this.loading();

    const chips = nodes.map((node): ValueChip => {
      const text = textOf(node);
      const option = text === '' ? undefined : options.find(candidate => matches(candidate.value, text));

      if (option) {
        return { id: node.id, text: this.optionLabel(option), code: String(option.value) };
      }
      return known && text !== '' ? { id: node.id, text, code: NOT_IN_LIST, notInList: true } : { id: node.id, text };
    });

    return {
      chips,
      checked: options.filter(option => nodes.some(node => matches(option.value, textOf(node)))).map(option => String(option.value)),
      count: nodes.filter(node => textOf(node) !== '').length
    };
  }

  /** Writes what the check changed: the nodes of an unchecked option go, a checked option adds one node at the end. */
  private applyDifference(next: string[]): void {
    const matches = this.matches;
    const options = this.options();
    const nodes = this.values();
    const had = options.filter(option => nodes.some(node => matches(option.value, textOf(node))));

    const unchecked = had.filter(option => !next.some(value => sameOptionValue(option.value, value)));
    const checked = next.filter(value => !had.some(option => sameOptionValue(option.value, value)));
    const removed = nodes.filter(node => unchecked.some(option => matches(option.value, textOf(node))));

    this.node.dispatch(toggleOptionValues(this.nodeId(), { remove: removed.map(node => node.id), add: checked }));
    // The list keeps the focus: the error waits until the user leaves the group
    this.errors().field(VALUES_FIELD).reset();
  }

  /** A removal: the error waits for the user to leave the group, unless the user is not in it. */
  private change(focusTarget: HTMLElement | null, removal: () => void): void {
    const inside = !!this.group()?.nativeElement.contains(document.activeElement);

    returnFocusToAfterQuestion(focusTarget, () => this.unparsedEdits.run(() => {
      removal();
      // A chip that was hidden until now can take the focus only after it is drawn
      if (focusTarget) {
        focusKeepingListClosed(focusTarget);
        afterNextRender(() => focusKeepingListClosed(focusTarget), { injector: this.injector });
      }

      if (inside) {
        this.errors().field(VALUES_FIELD).reset();
      } else {
        this.errors().field(VALUES_FIELD).leave();
      }
      this.cdr.markForCheck();
    }));
  }

  private trigger(): HTMLElement | null {
    return document.getElementById(this.triggerId);
  }
}
