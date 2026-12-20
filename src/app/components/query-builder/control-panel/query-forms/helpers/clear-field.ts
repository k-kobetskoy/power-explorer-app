import { AbstractControl } from '@angular/forms';

/** The clear button of a field: the button leaves with the value, so the focus goes back to the input. */
export function clearAndFocus(control: AbstractControl, inputId: string, value: unknown = ''): void {
  control.setValue(value);
  document.getElementById(inputId)?.focus();
}
