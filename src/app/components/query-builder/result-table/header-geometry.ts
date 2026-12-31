// Measurements of the header row of the result table. A cell is named by its index in the row; 0 is "#"

export function headerCells(table: HTMLTableElement): HTMLTableCellElement[] {
  return Array.from(table.querySelectorAll<HTMLTableCellElement>('th.result-header-cell'));
}

function textWidth(element: Node): number {
  const range = document.createRange();
  range.selectNodeContents(element);
  return range.getBoundingClientRect().width;
}

/**
 * The width a column needs to show its header and the cells on screen whole. 0 when it cannot be measured,
 * as in a panel that is not shown.
 */
export function contentWidth(table: HTMLTableElement, index: number): number {
  // the padding and the gap of the icon would still add up to a width
  if (!table.checkVisibility()) return 0;

  let widest = 0;

  for (const row of Array.from(table.rows)) {
    const cell = row.cells[index];
    if (!cell) continue;

    const name = cell.querySelector('.header-name');
    let width: number;
    if (name) {
      const caption = cell.querySelector('.header-caption');
      const icon = cell.querySelector('.header-icon');
      // 6px is the gap between the icon and the name
      width = Math.max(textWidth(name), caption ? textWidth(caption) : 0) + (icon ? icon.getBoundingClientRect().width + 6 : 0);
    } else {
      width = textWidth(cell);
    }

    if (width) {
      const style = getComputedStyle(cell);
      widest = Math.max(widest, width + parseFloat(style.paddingLeft) + parseFloat(style.paddingRight));
    }
  }

  return widest ? Math.ceil(widest) + 1 : 0;
}

export interface DropTarget {
  /** The place among the columns after "#" */
  index: number;
  /** The edge between two columns, in viewport coordinates */
  x: number;
}

/** Where a column dropped at `x` lands: before the first column whose middle is right of it */
export function dropTargetAt(table: HTMLTableElement, x: number): DropTarget {
  const boxes = headerCells(table).slice(1).map(cell => cell.getBoundingClientRect());
  const found = boxes.findIndex(box => x < box.left + box.width / 2);
  const index = found < 0 ? boxes.length : found;

  return { index, x: index < boxes.length ? boxes[index].left : boxes[boxes.length - 1].right };
}

/** Whether the point is in the box or no further than `reach` from one of its sides */
export function isWithin(box: DOMRect, x: number, y: number, reach: number): boolean {
  return x >= box.left - reach && x <= box.right + reach && y >= box.top - reach && y <= box.bottom + reach;
}

/** The right edge of the pinned "#" column, in viewport coordinates */
export function pinnedEdge(table: HTMLTableElement): number {
  return headerCells(table)[0].getBoundingClientRect().right;
}

/** Scrolls so that the header cell is in view and not under the pinned column */
export function scrollHeaderIntoView(scroll: HTMLElement, table: HTMLTableElement, cell: HTMLElement): void {
  const box = cell.getBoundingClientRect();
  const start = pinnedEdge(table);
  const end = scroll.getBoundingClientRect().left + scroll.clientWidth;

  if (box.left < start) {
    scroll.scrollLeft -= start - box.left;
  } else if (box.right > end) {
    scroll.scrollLeft += Math.min(box.right - end, box.left - start);
  }
}

/** Scrolls so that a cell of the body is in view: under neither the header row nor the pinned column */
export function scrollCellIntoView(scroll: HTMLElement, table: HTMLTableElement, cell: HTMLTableCellElement): void {
  const box = cell.getBoundingClientRect();
  const frame = scroll.getBoundingClientRect();
  const top = frame.top + table.tHead!.getBoundingClientRect().height;
  const bottom = frame.top + scroll.clientHeight;

  if (box.top < top) {
    scroll.scrollTop -= top - box.top;
  } else if (box.bottom > bottom) {
    scroll.scrollTop += box.bottom - bottom;
  }

  // "#" is pinned: it is in view however far the table is scrolled
  if (cell.cellIndex > 0) {
    scrollHeaderIntoView(scroll, table, cell);
  }
}
