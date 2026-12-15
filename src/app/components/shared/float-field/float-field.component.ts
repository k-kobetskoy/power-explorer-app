import {
  AfterContentInit, ChangeDetectionStrategy, DoCheck, ChangeDetectorRef, Component, ContentChild, DestroyRef,
  HostListener, Input, inject
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NgControl } from '@angular/forms';

/** True when a control value counts as "has a value" for the floating label (0 and false do). */
export function isFieldValueFilled(value: unknown): boolean {
  if (value === null || value === undefined || value === '') { return false; }
  if (Array.isArray(value)) { return value.length > 0; }
  return true;
}

/**
 * Floating-label shell for one form control (hlm-input-group, hlm-autocomplete-input or a hlm-select).
 * It renders a real `<label for>` over the projected control. The label floats on focus, when the control has
 * a value, or always with `pin`. The look lives in `src/styles/forms-styles.css` (`app-float-field`).
 */
@Component({
  selector: 'app-float-field',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '[class.fl-filled]': 'hasValue || pin',
    '[class.fl-pin]': 'pin',
  },
  template: `
    <div class="fl-box">
      <ng-content />
      <label class="fl-label" [attr.for]="for">
        <span class="fl-label-text">{{ label }}</span>
        @if (sub) { <span class="fl-label-sub">{{ sub }}</span> }
      </label>
    </div>
  `,
})
export class FloatFieldComponent implements AfterContentInit, DoCheck {
  /** Label text. */
  @Input({ required: true }) label: string;
  /** Id of the projected control (`inputId`, `buttonId` or the input id). */
  @Input({ required: true }) for: string;
  /** Muted second part of the label, e.g. the entity name in "From · contact". */
  @Input() sub: string;
  /** Keep the label floated even when empty (a select whose empty value has a meaning). */
  @Input() pin = false;
  /** For a control without an NgControl: whether it has a value. */
  @Input() set filled(value: boolean) { this.explicitFilled = value; this.refresh(); }

  @ContentChild(NgControl) private ngControl?: NgControl;

  hasValue = false;
  private explicitFilled: boolean | undefined;
  private typed = false;
  private lastValue: unknown;
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly destroyRef = inject(DestroyRef);

  ngAfterContentInit(): void {
    this.ngControl?.valueChanges?.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.refresh(true));
    this.refresh();
  }

  /** Forms fill controls with emitEvent: false when the node changes, so valueChanges alone misses it. */
  ngDoCheck(): void { this.refresh(); }

  /**
   * Text typed into an autocomplete is not in the control value until an option is picked. It counts from the
   * input event only: the DOM value lags behind the control value when a form switches to another node.
   */
  @HostListener('input', ['$event'])
  onInput(event: Event): void {
    const target = event.target as HTMLInputElement;
    this.typed = target?.tagName === 'INPUT' && isFieldValueFilled(target.value);
    this.refresh(true);
  }

  private refresh(markForCheck = false): void {
    const value = this.ngControl?.value;
    if (value !== this.lastValue) {
      this.lastValue = value;
      this.typed = false;
    }
    const next = this.explicitFilled ?? (isFieldValueFilled(value) || this.typed);
    if (next !== this.hasValue) {
      this.hasValue = next;
      if (markForCheck) { this.cdr.markForCheck(); }
    }
  }
}
