import { DEFAULT_LAYOUT, clampWidth, isDefaultLayout, moveColumn, orderedIds, setHidden, setWidths, shownIds } from './column-layout';

describe('column layout', () => {
  const present = ['a', 'b', 'c', 'd'];
  const ordered = (layout: { order: readonly string[] }, columns = present) => orderedIds(columns, layout.order);

  it('shows the order of the query until a column is moved', () => {
    expect(orderedIds(['b', 'a'], [])).toEqual(['b', 'a']);
  });

  it('puts a column before another one or at the end', () => {
    expect(ordered(moveColumn(DEFAULT_LAYOUT, present, 'c', 'a'))).toEqual(['c', 'a', 'b', 'd']);
    expect(ordered(moveColumn(DEFAULT_LAYOUT, present, 'a', null))).toEqual(['b', 'c', 'd', 'a']);
  });

  it('is the default layout again once the columns are back in the order of the query', () => {
    const moved = moveColumn(DEFAULT_LAYOUT, present, 'b', 'a');

    expect(isDefaultLayout(moved)).toBe(false);
    expect(isDefaultLayout(moveColumn(moved, present, 'a', 'b'))).toBe(true);
  });

  it('adds a column the user has not placed at the end', () => {
    const moved = moveColumn(DEFAULT_LAYOUT, ['a', 'b'], 'b', 'a');

    expect(ordered(moved, ['a', 'new', 'b'])).toEqual(['b', 'a', 'new']);
  });

  it('keeps the place of a column that an answer does not have', () => {
    const moved = moveColumn(DEFAULT_LAYOUT, present, 'd', 'b');
    const movedAgain = moveColumn(moved, ['a', 'b', 'c'], 'c', 'a');

    expect(ordered(movedAgain)).toEqual(['c', 'a', 'd', 'b']);
  });

  it('never hides the last column on screen', () => {
    const hidden = setHidden(DEFAULT_LAYOUT, present, ['b', 'c', 'd'], true);

    expect(shownIds(present, setHidden(hidden, present, ['a'], true).hidden)).toEqual(['a']);
  });

  it('keeps the first column on screen when all are hidden at once', () => {
    const moved = moveColumn(DEFAULT_LAYOUT, present, 'c', 'a');

    expect(shownIds(ordered(moved), setHidden(moved, present, present, true).hidden)).toEqual(['c']);
  });

  it('shows a column when every column of an answer is hidden', () => {
    expect(shownIds(['b', 'c'], new Set(['b', 'c']))).toEqual(['b']);
  });

  it('keeps the widths of the other columns', () => {
    const layout = setWidths(setWidths(DEFAULT_LAYOUT, [['a', 100], ['b', 120]]), [['b', 200]]);

    expect([...layout.widths]).toEqual([['a', 100], ['b', 200]]);
  });

  it('keeps a width between its limits', () => {
    expect([clampWidth(10), clampWidth(500), clampWidth(5000), clampWidth(900, 600)]).toEqual([64, 500, 1000, 600]);
  });
});
