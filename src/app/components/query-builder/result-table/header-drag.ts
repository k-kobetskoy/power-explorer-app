import { NgZone, signal } from '@angular/core';
import { Subscription, animationFrames } from 'rxjs';
import { dropTargetAt, isWithin, pinnedEdge } from './header-geometry';

/** While a header is dragged this close to an edge, the table scrolls by this much on each frame */
const SCROLL_EDGE = 40;
const SCROLL_STEP = 12;
/** Further than this from the table frame the pointer is off the table: a header let go there stays */
const DROP_REACH = 40;

/** The parts of the table on screen */
export interface TableElements {
  frame: HTMLElement;
  scroll: HTMLElement;
  table: HTMLTableElement;
}

export interface ColumnDrop {
  id: string;
  /** The place among the columns on screen, before the drop */
  index: number;
}

/**
 * A drag of a column header: where the column would land, the sideways scrolling at the edges and Escape.
 * CDK draws the preview and tells when the pointer moves; it does not sort, scroll or cancel here.
 */
export class HeaderDrag {
  readonly column = signal<string | null>(null);
  /** Where the dragged column would land, from the left of the table frame; null while nothing is dragged */
  readonly line = signal<number | null>(null);
  private index: number | null = null;
  private pointerX = 0;
  private pointerY = 0;
  private scrolling: Subscription | null = null;
  private stopKeys: (() => void) | null = null;

  constructor(private readonly ngZone: NgZone, private readonly elements: () => TableElements | null) { }

  start(id: string): void {
    this.column.set(id);
    this.index = null;

    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      this.cancel();
    };
    document.addEventListener('keydown', onKey, true);
    this.stopKeys = () => document.removeEventListener('keydown', onKey, true);
  }

  move(event: MouseEvent | TouchEvent): void {
    const pointer = 'touches' in event ? event.touches[0] : event;
    this.pointerX = pointer.clientX;
    this.pointerY = pointer.clientY;
    this.showLine();
    this.scrolling ??= this.ngZone.runOutsideAngular(() => animationFrames().subscribe(() => this.scroll()));
  }

  /** The pointer let go: the drop is taken once CDK has put the header back */
  release(): void {
    this.stopKeys?.();
    this.stopKeys = null;
    this.scrolling?.unsubscribe();
    this.scrolling = null;
    this.line.set(null);
  }

  /** The drop that is left to apply, once; null after a cancelled drag */
  drop(): ColumnDrop | null {
    const id = this.column();
    const index = this.index;
    this.column.set(null);
    this.index = null;
    return id === null || index === null ? null : { id, index };
  }

  /** CDK has no way to cancel a drag: the drop is forgotten and the pointer is let go for it */
  cancel(): void {
    if (!this.stopKeys) return;

    this.column.set(null);
    this.release();
    document.dispatchEvent(new MouseEvent('mouseup'));
  }

  private showLine(): void {
    const elements = this.elements();
    if (!elements) return;

    const box = elements.frame.getBoundingClientRect();
    if (!isWithin(box, this.pointerX, this.pointerY, DROP_REACH)) {
      this.index = null;
      this.line.set(null);
      return;
    }

    const { index, x } = dropTargetAt(elements.table, this.pointerX);
    this.index = index;

    // never left of "#", and inside the frame
    this.line.set(Math.min(Math.max(x, pinnedEdge(elements.table)), box.right - 3) - box.left - 1);
  }

  /** CDK would also scroll up, as the header is at the top edge: the table only scrolls sideways */
  private scroll(): void {
    const elements = this.elements();
    if (!elements || this.index === null) return;

    const { scroll, table } = elements;
    const step = this.pointerX > scroll.getBoundingClientRect().right - SCROLL_EDGE ? SCROLL_STEP
      : this.pointerX < pinnedEdge(table) + SCROLL_EDGE ? -SCROLL_STEP
        : 0;
    const before = scroll.scrollLeft;
    scroll.scrollLeft += step;
    if (scroll.scrollLeft !== before) {
      this.showLine();
    }
  }
}
