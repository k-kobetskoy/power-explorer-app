import { AbstractControl } from '@angular/forms';

/** Set on an input while it takes the focus back after a clear: AutocompleteFieldDirective keeps its list closed then. */
export const KEEP_LIST_CLOSED = 'data-keep-list-closed';

/** The clear button of a field: the button leaves with the value, so the focus goes back to the input. */
export function clearAndFocus(control: AbstractControl, inputId: string, value: unknown = ''): void {
  control.setValue(value);
  const input = document.getElementById(inputId);
  // The focus event is sent inside focus(), so the mark never outlives the call
  input?.setAttribute(KEEP_LIST_CLOSED, '');
  input?.focus();
  input?.removeAttribute(KEEP_LIST_CLOSED);
}
