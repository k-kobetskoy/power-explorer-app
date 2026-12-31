import { ChangeDetectionStrategy, ChangeDetectorRef, Component, DestroyRef, Injector, OnInit, afterNextRender, inject, input, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideX } from '@ng-icons/lucide';
import { BrnSelectMultiple } from '@spartan-ng/brain/select';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { HlmSelectImports } from '@spartan-ng/helm/select';
import { FloatFieldComponent } from '../../../../shared/float-field/float-field.component';
import { removeAttribute, setAttribute } from '../../../core/field-commands';
import { AttributeNames } from '../../../models/constants/attribute-names';
import { SQL_OPTIONS, sqlOptionItems } from '../../../models/constants/ui/sql-options';
import { UnparsedEditsService } from '../../../services/unparsed-edits.service';
import { QueryStore } from '../../../store/query-store';
import { ChipRemoval, ValueChip, ValueChipsComponent } from '../filter-condition-form/multi-value-form/value-chips.component';
import { CenterHighlightedOptionDirective } from '../helpers/center-highlighted-option.directive';
import { focusKeepingListClosed, returnFocusToAfterQuestion } from '../helpers/clear-field';
import { NodeBinding } from '../helpers/node-binding';
import { FieldErrorsDirective } from '../shared/field-errors.directive';

const TRIGGER_ID = 'root-options';

/**
 * The `options` of fetch: a list with checks of the known values, and a chip for each value of the attribute.
 * A check adds a value at the end, an uncheck removes it. The order and the values the app does not know stay.
 */
@Component({
  selector: 'app-sql-options-field',
  imports: [
    FieldErrorsDirective, FloatFieldComponent, NgIcon, HlmButtonImports, HlmSelectImports, CenterHighlightedOptionDirective,
    ReactiveFormsModule, ValueChipsComponent
  ],
  providers: [provideIcons({ lucideX })],
  host: { class: 'flex flex-col gap-1.5' },
  template: `
    <app-float-field label="SQL options" [for]="triggerId" [filled]="chips.length > 0" [appFieldErrors]="null" appFieldHint="root-options-note">
      <div class="relative">
        <hlm-select-multiple [formControl]="selection" (stateChanged)="onListState($event)">
          <hlm-select-trigger [buttonId]="triggerId" class="w-full">
            <span class="fl-select-count">{{ chips.length ? chips.length + ' selected' : '' }}</span>
          </hlm-select-trigger>
          <hlm-select-content *hlmSelectPortal appCenterHighlightedOption>
            @for (option of options; track option) {
              <hlm-select-item [value]="option">{{ option }}</hlm-select-item>
            }
          </hlm-select-content>
        </hlm-select-multiple>
        @if (chips.length) {
          <div class="absolute inset-y-0 right-8 z-10 flex items-center">
            <button hlmBtn variant="ghost" size="icon-xs" type="button" aria-label="Remove all values" (mousedown)="$event.preventDefault()" (click)="removeAll()">
              <ng-icon name="lucideX" />
            </button>
          </div>
        }
      </div>
    </app-float-field>
    @if (chips.length) {
      <app-value-chips [chips]="chips" (removed)="onRemoved($event)" />
    }
    <p id="root-options-note" class="text-muted-foreground text-xs">Use only when Microsoft support recommends it. A wrong option can slow the query down.</p>
    <p class="sr-only" aria-live="polite">{{ announcement }}</p>`,
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class SqlOptionsFieldComponent implements OnInit {
  private readonly store = inject(QueryStore);
  private readonly unparsedEdits = inject(UnparsedEditsService);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);

  readonly nodeId = input.required<string>();

  private readonly select = viewChild(BrnSelectMultiple);

  readonly triggerId = TRIGGER_ID;
  readonly options = SQL_OPTIONS;
  readonly selection = new FormControl<string[]>([]);
  chips: ValueChip[] = [];
  announcement = '';

  private node: NodeBinding;

  constructor() {
    // Before the subscriber below: the question about unparsed edits holds the check back, and Cancel shows the tree again
    this.unparsedEdits.guardControl(this.selection);
    this.selection.valueChanges.pipe(takeUntilDestroyed()).subscribe(values => this.applyDifference(values ?? []));
    this.unparsedEdits.questionOpened$.pipe(takeUntilDestroyed()).subscribe(() => this.select()?.close());
  }

  ngOnInit(): void {
    this.node = new NodeBinding(this.store, this.nodeId(), this.destroyRef);
    this.store.attribute$(this.nodeId(), AttributeNames.rootOptions)
      .pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.refresh());
  }

  /** The listbox of the brain select has no `aria-multiselectable`, and the files of the UI library are not edited. */
  onListState(state: unknown): void {
    if (state !== 'open') {
      return;
    }

    afterNextRender(() => {
      const listId = document.getElementById(TRIGGER_ID)?.getAttribute('aria-controls');
      if (listId) {
        document.getElementById(listId)?.setAttribute('aria-multiselectable', 'true');
      }
    }, { injector: this.injector });
  }

  onRemoved(removal: ChipRemoval): void {
    const items = this.items();
    const index = removal.id as number;
    const left = items.length - 1;
    // The mouse leaves the focus where it is. From the keyboard it goes to the next chip, or to the field when there is none
    const focusTarget = removal.viaKeyboard ? removal.focusNext ?? this.trigger() : null;

    this.change(focusTarget, () => {
      const removed = items[index]?.trim();
      this.write(items.filter((_, at) => at !== index));
      this.announcement = `Removed ${removed}. ${left} ${left === 1 ? 'value' : 'values'} left.`;
    });
  }

  removeAll(): void {
    this.change(this.trigger(), () => {
      this.write([]);
      this.announcement = 'All values removed.';
    });
  }

  private items(): string[] {
    return sqlOptionItems(this.node.value(AttributeNames.rootOptions) ?? '');
  }

  private refresh(): void {
    const names = this.items().map(item => item.trim());
    // The chips are told apart by their place: the same value can be there twice
    this.chips = names.map((name, index): ValueChip =>
      SQL_OPTIONS.includes(name) ? { id: index, text: name } : { id: index, text: name, code: 'not in the list', notInList: true });
    this.selection.setValue(SQL_OPTIONS.filter(option => names.includes(option)), { emitEvent: false });
    this.cdr.markForCheck();
  }

  private applyDifference(next: string[]): void {
    const items = this.items();
    const names = items.map(item => item.trim());
    const kept = items.filter((_, index) => !SQL_OPTIONS.includes(names[index]) || next.includes(names[index]));
    this.write([...kept, ...next.filter(option => !names.includes(option))]);
  }

  private write(items: string[]): void {
    const id = this.nodeId();
    this.node.dispatch(items.length
      ? setAttribute(id, AttributeNames.rootOptions, items.join(','))
      : removeAttribute(id, AttributeNames.rootOptions));
  }

  private change(focusTarget: HTMLElement | null, removal: () => void): void {
    returnFocusToAfterQuestion(focusTarget, () => this.unparsedEdits.run(() => {
      removal();
      // A chip that was hidden until now can take the focus only after it is drawn
      if (focusTarget) {
        focusKeepingListClosed(focusTarget);
        afterNextRender(() => focusKeepingListClosed(focusTarget), { injector: this.injector });
      }
      this.cdr.markForCheck();
    }));
  }

  private trigger(): HTMLElement | null {
    return document.getElementById(TRIGGER_ID);
  }
}
