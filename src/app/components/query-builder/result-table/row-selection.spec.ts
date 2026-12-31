import { ResultRow } from '../services/result-table/result-rows';
import { NO_SELECTION, RowSelection, inTableOrder, selectAll, selectOnly, selectRange, toggleRow } from './row-selection';

describe('row selection', () => {
  const rows = [1, 2, 3, 4, 5].map(number => ({ number }) as ResultRow);
  const [one, two, three, four, five] = rows;
  const numbers = (selection: RowSelection, ordered = rows) => inTableOrder(selection, ordered).map(row => row.number);

  it('selects one row alone', () => {
    expect(numbers(selectOnly(two))).toEqual([2]);
  });

  it('adds and removes a row, and lists the rows in the order of the table', () => {
    const picked = toggleRow(selectOnly(four), two);

    expect(numbers(picked)).toEqual([2, 4]);
    expect(numbers(toggleRow(picked, four))).toEqual([2]);
    expect(numbers(picked)).toEqual([2, 4]);
  });

  it('selects from the last row picked without Shift, in either direction, and replaces the rest', () => {
    const anchored = toggleRow(selectOnly(one), three);

    const down = selectRange(anchored, rows, five);
    expect(numbers(down)).toEqual([3, 4, 5]);
    // the anchor stays, so the next range starts at the same row
    expect(numbers(selectRange(down, rows, two))).toEqual([2, 3]);
  });

  it('selects the row alone when there is nothing to start a range from', () => {
    expect(numbers(selectRange(NO_SELECTION, rows, three))).toEqual([3]);
    expect(numbers(selectRange(selectOnly(one), [two, three], three))).toEqual([3]);
  });

  it('selects every row it is given', () => {
    expect(numbers(selectAll(NO_SELECTION, [two, four]))).toEqual([2, 4]);
  });
});
