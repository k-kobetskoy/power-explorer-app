import { Directive, HostListener, effect, inject, untracked } from '@angular/core';
import { BrnAutocompleteSearch } from '@spartan-ng/brain/autocomplete';

/**
 * Makes a Spartan autocomplete field behave as the Material one did.
 *
 * - The input shows the value of the control also when the field is created with it. The brain input
 *   writes its empty search text over the value in that case, so the search text follows the value.
 * - The list opens when the input gets the focus or is clicked, without a typed character. Only the input
 *   counts: the clear button next to it does not open the list.
 */
@Directive({
  selector: 'hlm-autocomplete-search[appAutocompleteField]'
})
export class AutocompleteFieldDirective {
  private readonly autocomplete = inject(BrnAutocompleteSearch, { self: true });

  constructor() {
    effect(() => {
      const value = this.autocomplete.value();
      untracked(() => {
        const toText = this.autocomplete.itemToString();
        const text = value === null || value === undefined ? '' : toText ? toText(value) : String(value);
        if (this.autocomplete.search() !== text) {
          this.autocomplete.search.set(text);
        }
      });
    });
  }

  @HostListener('focusin', ['$event.target'])
  @HostListener('click', ['$event.target'])
  open(target: EventTarget): void {
    if (target instanceof HTMLInputElement) {
      this.autocomplete.open();
    }
  }
}
