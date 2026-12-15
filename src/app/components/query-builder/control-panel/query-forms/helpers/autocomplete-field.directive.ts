import { Directive, DoCheck, ElementRef, HostListener, Input, OnChanges, effect, inject, untracked } from '@angular/core';
import { BrnAutocompleteSearch } from '@spartan-ng/brain/autocomplete';

/**
 * Makes a Spartan autocomplete field behave as the Material one did.
 *
 * - The input shows the value of the control also when the field is created with it. The brain input
 *   writes its empty search text over the value in that case, so the search text follows the value.
 * - The list opens when the input gets the focus or is clicked, without a typed character. Only the input
 *   counts: the clear button next to it does not open the list.
 * - `appAutocompleteDescribedBy` is the `aria-describedby` of the inner input (the helm component has no input for it).
 */
@Directive({
  selector: 'hlm-autocomplete-search[appAutocompleteField]'
})
export class AutocompleteFieldDirective implements OnChanges, DoCheck {
  /** Ids of the messages that belong to the field, empty for none; null leaves the input alone. */
  @Input() appAutocompleteDescribedBy: string | null = null;

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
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

  ngOnChanges(): void {
    this.applyDescribedBy();
  }

  // The input is rendered by the child component, maybe after the first change of the binding
  ngDoCheck(): void {
    this.applyDescribedBy();
  }

  private applyDescribedBy(): void {
    // null: the form does not manage it, the input keeps whatever it has
    const input = this.host.nativeElement.querySelector('input');
    if (!input || this.appAutocompleteDescribedBy === null || this.appAutocompleteDescribedBy === undefined) {
      return;
    }

    if (!this.appAutocompleteDescribedBy) {
      input.removeAttribute('aria-describedby');
    } else if (input.getAttribute('aria-describedby') !== this.appAutocompleteDescribedBy) {
      input.setAttribute('aria-describedby', this.appAutocompleteDescribedBy);
    }
  }

  @HostListener('focusin', ['$event.target'])
  @HostListener('click', ['$event.target'])
  open(target: EventTarget): void {
    if (target instanceof HTMLInputElement) {
      this.autocomplete.open();
    }
  }
}
