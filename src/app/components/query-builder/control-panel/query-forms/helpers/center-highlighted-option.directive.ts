import { DestroyRef, Directive, ElementRef, NgZone, inject } from '@angular/core';

/**
 * Keeps the highlighted option of an open Spartan select list in view.
 *
 * The brain select scrolls the highlighted option into view while its list is still about 144 px wide and 1 px high.
 * The options wrap into more lines there, so the offset it scrolls to is too far when the list gets its real size.
 * This puts the option in the middle once the list has that size.
 * See docs/research/2026-12-21-PER-205-select-list-opens-scrolled-past-the-selection.md in the notes repository.
 */
@Directive({
  selector: 'hlm-select-content[appCenterHighlightedOption]'
})
export class CenterHighlightedOptionDirective {
  constructor() {
    const list = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    const observer = new ResizeObserver(() => {
      if (list.clientHeight <= 1) return;
      observer.disconnect();
      const option = list.querySelector<HTMLElement>('hlm-select-item[data-highlighted]');
      if (option) {
        list.scrollTop = option.offsetTop - (list.clientHeight - option.offsetHeight) / 2;
      }
    });
    inject(NgZone).runOutsideAngular(() => observer.observe(list));
    inject(DestroyRef).onDestroy(() => observer.disconnect());
  }
}
