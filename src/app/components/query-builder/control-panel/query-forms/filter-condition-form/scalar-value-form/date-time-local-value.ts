import { Directive, ElementRef, HostListener, Input, Renderer2, forwardRef, inject } from '@angular/core';
import { ControlValueAccessor, NG_VALUE_ACCESSOR } from '@angular/forms';

const DATE_ONLY = /^(\d{4}-\d{2}-\d{2})$/;
const DATE_TIME = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)(?:Z|[+-]\d{2}(?::?\d{2})?)?$/i;

/**
 * What a datetime-local input can show for the value of a condition. The input empties anything but
 * a local date and time, so a date alone gets midnight and a time zone is dropped without converting:
 * the digits stay the ones written in the XML. Text that is no date is returned as it is.
 */
export function toDateTimeLocalValue(value: string | null | undefined): string {
  const text = (value ?? '').trim();

  const dateOnly = DATE_ONLY.exec(text);
  if (dateOnly) {
    return `${dateOnly[1]}T00:00`;
  }

  const dateTime = DATE_TIME.exec(text);
  return dateTime ? `${dateTime[1]}T${dateTime[2]}` : text;
}

const DATE_PART = /^(\d{4}-\d{2}-\d{2})(?:[T ]|$)/;

/**
 * What a date input can show for the value of a condition: the day of a date with a time. The time stays in
 * the query until the user picks another day. Text that is no date is returned as it is.
 */
export function toDateValue(value: string | null | undefined): string {
  const text = (value ?? '').trim();
  return DATE_PART.exec(text)?.[1] ?? text;
}

/**
 * Value accessor that shows the value of the control in a form a datetime-local or a date input accepts. The
 * control keeps its value: only what the user picks is written to it. Inputs of another type show the value as it is.
 * It also sets the type of the input (`[type]`), so the value is shown again in the form of the new type.
 */
@Directive({
  selector: 'input[appDateTimeLocal]',
  providers: [{ provide: NG_VALUE_ACCESSOR, useExisting: forwardRef(() => DateTimeLocalValueAccessor), multi: true }],
  host: { '(blur)': 'onTouched()' }
})
export class DateTimeLocalValueAccessor implements ControlValueAccessor {
  private readonly element = inject<ElementRef<HTMLInputElement>>(ElementRef);
  private readonly renderer = inject(Renderer2);

  private value: string | null = null;

  @Input() set type(type: string) {
    this.renderer.setProperty(this.element.nativeElement, 'type', type);
    this.show();
  }

  onChange: (value: string) => void = () => { };
  onTouched: () => void = () => { };

  @HostListener('input')
  protected onInput(): void {
    this.value = this.element.nativeElement.value;
    this.onChange(this.value);
  }

  writeValue(value: string | null): void {
    this.value = value;
    this.show();
  }

  private show(): void {
    const input = this.element.nativeElement;
    const shown = input.type === 'datetime-local' ? toDateTimeLocalValue(this.value)
      : input.type === 'date' ? toDateValue(this.value)
      : (this.value ?? '');
    this.renderer.setProperty(input, 'value', shown);
  }

  registerOnChange(fn: (value: string) => void): void {
    this.onChange = fn;
  }

  registerOnTouched(fn: () => void): void {
    this.onTouched = fn;
  }

  setDisabledState(isDisabled: boolean): void {
    this.renderer.setProperty(this.element.nativeElement, 'disabled', isDisabled);
  }
}
