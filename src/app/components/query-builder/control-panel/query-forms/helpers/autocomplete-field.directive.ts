import { DestroyRef, Directive, DoCheck, ElementRef, HostListener, Input, OnChanges, effect, inject, untracked } from '@angular/core';
import { BrnAutocompleteSearch } from '@spartan-ng/brain/autocomplete';
import { KEEP_LIST_CLOSED } from './clear-field';

/**
 * Makes a Spartan autocomplete field behave as the Material one did.
 *
 * - The input shows the value of the control also when the field is created with it. The brain input
 *   writes its empty search text over the value in that case, so the search text follows the value.
 * - The list opens when the input gets the focus or is clicked, without a typed character. Only the input
 *   counts: the clear button next to it does not open the list, and neither does the focus it gives back (clearAndFocus).
 * - Escape with the list closed does not clear the value (brain's input does that); it never reaches the input then.
 * - `appAutocompleteDescribedBy` is the `aria-describedby` of the inner input (the helm component has no input for it).
 *   The error id that FieldErrorsDirective adds (`error-...`) stays.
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
    // Capture phase: runs before the keydown handler of the inner input, which resets the value on Escape
    const element = this.host.nativeElement;
    const onKeydown = (event: KeyboardEvent) => this.keepValueOnEscape(event);
    element.addEventListener('keydown', onKeydown, true);
    inject(DestroyRef).onDestroy(() => element.removeEventListener('keydown', onKeydown, true));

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

  keepValueOnEscape(event: KeyboardEvent): void {
    if (event.key === 'Escape' && !this.autocomplete.isExpanded()) {
      event.stopPropagation();
    }
  }

  private applyDescribedBy(): void {
    // null: the form does not manage it, the input keeps whatever it has
    const input = this.host.nativeElement.querySelector('input');
    if (!input || this.appAutocompleteDescribedBy === null || this.appAutocompleteDescribedBy === undefined) {
      return;
    }

    const errorIds = (input.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(token => token.startsWith('error-'));
    const describedBy = [this.appAutocompleteDescribedBy, ...errorIds].filter(Boolean).join(' ');

    if (!describedBy) {
      input.removeAttribute('aria-describedby');
    } else if (input.getAttribute('aria-describedby') !== describedBy) {
      input.setAttribute('aria-describedby', describedBy);
    }
  }

  @HostListener('focusin', ['$event.target'])
  @HostListener('click', ['$event.target'])
  open(target: EventTarget): void {
    if (target instanceof HTMLInputElement && !target.hasAttribute(KEEP_LIST_CLOSED)) {
      this.autocomplete.open();
    }
  }
}
