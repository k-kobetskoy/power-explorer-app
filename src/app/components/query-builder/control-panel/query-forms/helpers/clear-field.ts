import { AbstractControl } from '@angular/forms';

/** Set on an input while it takes the focus back after a clear: AutocompleteFieldDirective keeps its list closed then. */
export const KEEP_LIST_CLOSED = 'data-keep-list-closed';

/** Set on an input while its change is made: UnparsedEditsService gives it the focus after "Discard edits". */
export const RETURN_FOCUS = 'data-return-focus';

/** Focuses the input without opening its list. */
export function focusKeepingListClosed(input: HTMLElement | null): void {
  // The focus event is sent inside focus(), so the mark never outlives the call
  input?.setAttribute(KEEP_LIST_CLOSED, '');
  input?.focus();
  input?.removeAttribute(KEEP_LIST_CLOSED);
}

/**
 * Makes a change that a clear button started. When a question about unparsed edits holds the change back,
 * the input gets the focus after the answer: the button is gone with the value, and the dialog would return the focus to it.
 */
export function returnFocusAfterQuestion(inputId: string, change: () => void): void {
  returnFocusToAfterQuestion(document.getElementById(inputId), change);
}

/** The same for an element that is known already, as the chip that follows a removed one. */
export function returnFocusToAfterQuestion(element: HTMLElement | null, change: () => void): void {
  element?.setAttribute(RETURN_FOCUS, '');
  try {
    change();
  } finally {
    element?.removeAttribute(RETURN_FOCUS);
  }
}

/** The clear button of a field: the button leaves with the value, so the focus goes back to the input. */
export function clearAndFocus(control: AbstractControl, inputId: string, value: unknown = ''): void {
  returnFocusAfterQuestion(inputId, () => control.setValue(value));
  focusKeepingListClosed(document.getElementById(inputId));
}
