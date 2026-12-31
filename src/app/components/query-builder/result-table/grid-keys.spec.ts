import { cellAfterKey } from './grid-keys';

describe('cellAfterKey', () => {
  const at = (key: string, row: number, column: number, mod = false) => cellAfterKey(key, mod, { row, column }, 3, 4);

  it('moves by one cell and stops at the edges of the page', () => {
    expect(at('ArrowDown', 0, 1)).toEqual({ row: 1, column: 1 });
    expect(at('ArrowRight', 0, 1)).toEqual({ row: 0, column: 2 });
    expect(at('ArrowUp', 0, 1)).toEqual({ row: 0, column: 1 });
    expect(at('ArrowLeft', 1, 0)).toEqual({ row: 1, column: 0 });
    expect(at('ArrowDown', 2, 3)).toEqual({ row: 2, column: 3 });
    expect(at('ArrowRight', 2, 3)).toEqual({ row: 2, column: 3 });
  });

  it('goes to the ends of the row, and with Ctrl to the ends of the page', () => {
    expect(at('Home', 1, 2)).toEqual({ row: 1, column: 0 });
    expect(at('End', 1, 2)).toEqual({ row: 1, column: 3 });
    expect(at('Home', 1, 2, true)).toEqual({ row: 0, column: 0 });
    expect(at('End', 1, 2, true)).toEqual({ row: 2, column: 3 });
  });

  it('leaves other keys alone', () => {
    expect(at('ArrowDown', 0, 0, true)).toBeNull();
    expect(at('a', 0, 0)).toBeNull();
  });
});
