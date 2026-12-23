import { DestroyRef, Directive, DoCheck, ElementRef, HostListener, Input, OnChanges, effect, inject, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NgControl } from '@angular/forms';
import { BrnAutocompleteSearch } from '@spartan-ng/brain/autocomplete';
import { UnparsedEditsService } from '../../../services/unparsed-edits.service';
import { KEEP_LIST_CLOSED } from './clear-field';
import { listOpened, setTyping } from './suggestions';

/**
 * Makes a Spartan autocomplete field behave as the Material one did.
 *
 * - The input shows the value of the control also when the field is created with it. The brain input
 *   writes its empty search text over the value in that case, so the search text follows the value.
 * - The list opens when the input gets the focus or is clicked, without a typed character. Only the input
 *   counts: the clear button next to it does not open the list, and neither does the focus it gives back (clearAndFocus).
 * - Escape with the list closed does not clear the value (brain's input does that); it never reaches the input then.
 *   The focus goes to the query tree instead, as the Escape of the other fields does.
 * - A question about unparsed edits closes the list, and the focus the dialog gives back does not open it again;
 *   the next key or click does.
 * - The suggestion list is filtered from the first typed character until the list closes, and full otherwise
 *   (see `setTyping`). A pick, Escape and a click outside all close the list. The lists also learn when it opens.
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
  private readonly ngControl = inject(NgControl, { self: true, optional: true });
  private readonly unparsedEdits = inject(UnparsedEditsService);

  constructor() {
    // Capture phase: runs before the keydown handler of the inner input, which resets the value on Escape
    const element = this.host.nativeElement;
    const onKeydown = (event: KeyboardEvent) => this.keepValueOnEscape(event);
    element.addEventListener('keydown', onKeydown, true);
    // Capture phase too: the value of the typed text is reported by the inner input, after this
    const onInput = (event: Event) => this.startTyping(event);
    element.addEventListener('input', onInput, true);
    inject(DestroyRef).onDestroy(() => {
      element.removeEventListener('keydown', onKeydown, true);
      element.removeEventListener('input', onInput, true);
    });

    this.unparsedEdits.questionOpened$.pipe(takeUntilDestroyed()).subscribe(() => this.closeForQuestion());

    effect(() => {
      const expanded = this.autocomplete.isExpanded();
      untracked(() => expanded ? this.announceOpened() : this.stopTyping());
    });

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

  private closeForQuestion(): void {
    const input = this.host.nativeElement.querySelector('input');
    if (!input || input !== document.activeElement) {
      return;
    }

    // The field takes the value of the control back after this (see the effect above), which can open the list again
    this.autocomplete.close();
    // eslint-disable-next-line no-restricted-globals -- closes the list again after the field took its value back
    setTimeout(() => this.autocomplete.close());
    input.setAttribute(KEEP_LIST_CLOSED, '');
    const release = () => {
      input.removeAttribute(KEEP_LIST_CLOSED);
      input.removeEventListener('pointerdown', release, true);
      input.removeEventListener('keydown', release, true);
    };
    input.addEventListener('pointerdown', release, true);
    input.addEventListener('keydown', release, true);
  }

  private startTyping(event: Event): void {
    if (event.target instanceof HTMLInputElement && this.ngControl?.control) {
      setTyping(this.ngControl.control, true);
    }
  }

  private announceOpened(): void {
    if (this.ngControl?.control) {
      listOpened(this.ngControl.control);
    }
  }

  private stopTyping(): void {
    if (this.ngControl?.control) {
      setTyping(this.ngControl.control, false);
    }
  }

  keepValueOnEscape(event: KeyboardEvent): void {
    if (event.key === 'Escape' && !this.autocomplete.isExpanded()) {
      event.stopPropagation();
      // The key stops here, so the shortcut table never sees it: leaving the form for the tree is done here
      this.unparsedEdits.focusTree$.next();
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
