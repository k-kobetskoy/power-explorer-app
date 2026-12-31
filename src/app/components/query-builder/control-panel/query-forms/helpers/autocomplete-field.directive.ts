import { DestroyRef, Directive, DoCheck, ElementRef, HostListener, Input, NgZone, OnChanges, effect, inject, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NgControl } from '@angular/forms';
import { BrnAutocompleteSearch } from '@spartan-ng/brain/autocomplete';
import { merge } from 'rxjs';
import { ListFilterService } from '../../../services/list-filter.service';
import { UnparsedEditsService } from '../../../services/unparsed-edits.service';
import { KEEP_LIST_CLOSED } from './clear-field';
import { listOpened, setTyping } from './suggestions';

/** The keys the list moves its highlight with. */
const HIGHLIGHT_KEYS = ['ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown'];

/**
 * Makes a Spartan autocomplete field behave as the Material one did.
 *
 * - The input shows the value of the control also when the field is created with it. The brain input
 *   writes its empty search text over the value in that case, so the search text follows the value.
 * - The list opens when the input gets the focus or is clicked, without a typed character. Only the input
 *   counts: the clear button next to it does not open the list, and neither does the focus it gives back (clearAndFocus).
 * - Escape with the list closed does not clear the value (brain's input does that); it never reaches the input then.
 *   The focus goes to the query tree instead, as the Escape of the other fields does.
 * - A question about unparsed edits and the dialog of the list filter close the list, and the focus the dialog gives
 *   back does not open it again; the next key or click does.
 * - The suggestion list is filtered from the first typed character until the list closes, and full otherwise
 *   (see `setTyping`). A pick, Escape and a click outside all close the list. The lists also learn when it opens.
 * - The mouse highlights an option only when it moves or scrolls the list with the wheel. An option that comes under
 *   a resting pointer, because the list opens or the keys scroll it, stays as it was, so Enter does not take it.
 * - After a wheel scroll the highlight is on the option under the pointer, or nowhere, so Enter does not take an
 *   option that went out of sight.
 * - A list that opens again has no highlight from before.
 * - Enter takes a typed name of an option, not the option the mouse highlighted. It takes the highlighted option
 *   when the keys moved the highlight there.
 * - `appAutocompleteDescribedBy` is the `aria-describedby` of the inner input (the helm component has no input for it).
 *   The error id that FieldErrorsDirective adds (`error-...`) stays.
 */
@Directive({
  selector: 'hlm-autocomplete-search[appAutocompleteField]',
  exportAs: 'appAutocompleteField'
})
export class AutocompleteFieldDirective implements OnChanges, DoCheck {
  /** Ids of the messages that belong to the field, empty for none; null leaves the input alone. */
  @Input() appAutocompleteDescribedBy: string | null = null;

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly autocomplete = inject(BrnAutocompleteSearch, { self: true });
  private readonly ngControl = inject(NgControl, { self: true, optional: true });
  private readonly unparsedEdits = inject(UnparsedEditsService);
  private highlightMovedByKeys = false;
  /** The `mouseenter` that this directive sends for the mouse. */
  private pointerEnter: Event | null = null;
  /** Where the pointer was when it turned the wheel; null once a key is pressed or the list closes. */
  private wheel: { x: number, y: number } | null = null;

  constructor() {
    this.highlightOnlyByMouse();

    // Capture phase: runs before the keydown handler of the inner input, which resets the value on Escape
    // and selects the highlighted option on Enter
    const element = this.host.nativeElement;
    const onKeydown = (event: KeyboardEvent) => {
      this.keepValueOnEscape(event);
      this.followHighlight(event);
    };
    element.addEventListener('keydown', onKeydown, true);
    // Capture phase too: the value of the typed text is reported by the inner input, after this
    const onInput = (event: Event) => this.startTyping(event);
    element.addEventListener('input', onInput, true);
    inject(DestroyRef).onDestroy(() => {
      element.removeEventListener('keydown', onKeydown, true);
      element.removeEventListener('input', onInput, true);
    });

    merge(this.unparsedEdits.questionOpened$, inject(ListFilterService).dialogOpening$)
      .pipe(takeUntilDestroyed()).subscribe(() => this.closeForQuestion());

    effect(() => {
      const expanded = this.autocomplete.isExpanded();
      untracked(() => expanded ? this.announceOpened() : this.onClosed());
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

  // Brain highlights an option on `mouseenter`, which the browser also sends to an option that comes under a resting
  // pointer. It sends no `mousemove` then. The list is in an overlay, so the listeners are on the document
  private highlightOnlyByMouse(): void {
    const isOwnOption = (element: Element | null) => !!element && this.autocomplete.items().some(item => item.id() === element.id);
    const holdBackEnter = (event: Event) => {
      if (event !== this.pointerEnter && event.target instanceof Element && isOwnOption(event.target)) {
        event.stopPropagation();
      }
    };
    const highlight = (option: Element | null | undefined) => {
      // A closing list takes none: it can open again before it is gone
      if (this.autocomplete.isExpanded() && option && option.id !== this.autocomplete.keyManager.activeItem?.id() && isOwnOption(option)) {
        this.pointerEnter = new MouseEvent('mouseenter');
        option.dispatchEvent(this.pointerEnter);
      }
    };
    const enterOnMove = (event: Event) => highlight(event.target instanceof Element ? event.target.closest('[role="option"]') : null);
    const rememberWheel = (event: WheelEvent) => {
      this.wheel = { x: event.clientX, y: event.clientY };
    };
    const followWheel = (event: Event) => {
      const list = event.target;
      if (!this.wheel || !this.autocomplete.isExpanded() || !(list instanceof Element) || !isOwnOption(list.querySelector('[role="option"]'))) {
        return;
      }

      this.highlightMovedByKeys = false;
      const option = document.elementFromPoint(this.wheel.x, this.wheel.y)?.closest('[role="option"]') ?? null;
      if (isOwnOption(option)) {
        highlight(option);
      } else {
        this.autocomplete.keyManager.setActiveItem(-1);
      }
    };

    // Outside Angular: a move of the mouse alone must not check the whole page
    inject(NgZone).runOutsideAngular(() => {
      document.addEventListener('mouseenter', holdBackEnter, true);
      document.addEventListener('mousemove', enterOnMove, true);
      document.addEventListener('wheel', rememberWheel, { capture: true, passive: true });
      document.addEventListener('scroll', followWheel, true);
    });
    inject(DestroyRef).onDestroy(() => {
      document.removeEventListener('mouseenter', holdBackEnter, true);
      document.removeEventListener('mousemove', enterOnMove, true);
      document.removeEventListener('wheel', rememberWheel, true);
      document.removeEventListener('scroll', followWheel, true);
    });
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

  /**
   * For a form that reads Enter before the autocomplete does. `isName` says that the typed text is a name the
   * form knows. True when that text wins over the highlighted option; the autocomplete then selects nothing.
   */
  keepTypedName(isName: boolean): boolean {
    if (!isName || this.highlightMovedByKeys) {
      return false;
    }

    this.autocomplete.keyManager.setActiveItem(-1);
    return true;
  }

  private followHighlight(event: KeyboardEvent): void {
    this.wheel = null;
    if (event.key === 'Enter') {
      this.highlightTypedName(event.target);
    } else if (HIGHLIGHT_KEYS.includes(event.key)) {
      // With a modifier the list does not move; with the list closed the arrows only open it
      const moves = this.autocomplete.isExpanded() && !(event.shiftKey || event.ctrlKey || event.altKey || event.metaKey);
      this.highlightMovedByKeys ||= moves;
    }
  }

  // The mouse may have moved onto an option before the text was typed, and Enter takes the highlighted one
  private highlightTypedName(input: EventTarget | null): void {
    const { keyManager } = this.autocomplete;
    if (this.highlightMovedByKeys || !(input instanceof HTMLInputElement) || !keyManager.activeItem) {
      return;
    }

    const typed = input.value.trim().toLowerCase();
    const named = this.autocomplete.items().find(item => {
      const value: unknown = item.value();
      return typeof value === 'string' && value.toLowerCase() === typed;
    });
    if (named) {
      keyManager.setActiveItem(named);
    }
  }

  private startTyping(event: Event): void {
    this.highlightMovedByKeys = false;
    if (event.target instanceof HTMLInputElement && this.ngControl?.control) {
      setTyping(this.ngControl.control, true);
    }
  }

  private announceOpened(): void {
    if (this.ngControl?.control) {
      listOpened(this.ngControl.control);
    }
  }

  private onClosed(): void {
    this.highlightMovedByKeys = false;
    this.wheel = null;
    // Brain drops the highlight only when the list is gone, and a list that opens again before that keeps it
    this.autocomplete.keyManager.setActiveItem(-1);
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
