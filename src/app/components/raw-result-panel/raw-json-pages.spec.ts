import { JsonText, RawJsonPages } from './raw-json-pages';

describe('RawJsonPages', () => {
  const row = (name: string) => ({ name });
  /** The length of one row of `row('Name 1')` in the JSON of an answer */
  const rowLength = JSON.stringify([[row('Name 1')]], null, 2).length - '[\n  [\n    '.length - '\n  ]\n]'.length;
  const rows = (count: number) => Array.from({ length: count }, (_, index) => row(`Name ${index + 1}`));
  const answer = (value: unknown[]) => ({ '@odata.context': 'context', value, '@Microsoft.Dynamics.CRM.morerecords': true });
  const textOf = ({ head, rows, tail }: JsonText) => head + rows + tail;
  const names = (text: JsonText): string[] => {
    const parsed = JSON.parse(textOf(text));
    return (parsed.value ?? parsed).map((item: { name: string }) => item.name);
  };
  /** Three rows to a part; a result of more than four is split */
  const pages = () => new RawJsonPages(rowLength * 4, rowLength * 3);

  it('gives a result that fits whole, as JSON.stringify writes it', () => {
    const nested = [{ a: { b: [1, 2] }, c: 'line\nbreak', value: 'x' }, { a: null }];
    for (const data of [answer(nested), nested, { value: 'a column', name: 'one row' }, answer([]), { value: [] }]) {
      const view = new RawJsonPages();

      expect(textOf(view.open(data))).toBe(JSON.stringify(data, null, 2));
      expect(view.range).toBeNull();
    }
  });

  it('has no text for no result', () => {
    expect(textOf(new RawJsonPages().open(null))).toBe('');
  });

  it('splits a result that is too long and keeps the rest of the answer in every part', () => {
    const view = pages();
    const data = answer(rows(8));

    const first = view.open(data);

    expect(textOf(first)).toBe(JSON.stringify({ ...data, value: rows(3) }, null, 2));
    expect(view.range).toEqual({ first: 1, last: 3, total: 8 });
  });

  it('goes forward and back over the same parts', () => {
    const view = pages();
    view.open(answer(rows(8)));

    expect(names(view.next())).toEqual(['Name 4', 'Name 5', 'Name 6']);
    expect(names(view.next())).toEqual(['Name 7', 'Name 8']);
    expect(view.range).toEqual({ first: 7, last: 8, total: 8 });
    expect(names(view.next())).toEqual(['Name 7', 'Name 8']);
    expect(names(view.previous())).toEqual(['Name 4', 'Name 5', 'Name 6']);
    expect(names(view.previous())).toEqual(['Name 1', 'Name 2', 'Name 3']);
    expect(names(view.previous())).toEqual(['Name 1', 'Name 2', 'Name 3']);
  });

  it('fills the parts by the length of the rows, not by their number', () => {
    const view = pages();
    const long = 'x'.repeat(rowLength);

    view.open(answer([row('a'), row(long), row('b'), row('c'), row('d'), row('e')]));
    expect(view.range).toEqual({ first: 1, last: 2, total: 6 });
    view.next();
    expect(view.range).toEqual({ first: 3, last: 5, total: 6 });
  });

  it('gives a row longer than a part a part of its own', () => {
    const view = pages();
    const huge = row('x'.repeat(rowLength * 10));

    expect(names(view.open(answer([row('a'), huge, row('b')])))).toEqual(['a']);
    expect(names(view.next())).toEqual([huge.name]);
    expect(view.range).toEqual({ first: 2, last: 2, total: 3 });
    expect(names(view.next())).toEqual(['b']);
  });

  it('gives a result of one huge row whole', () => {
    const view = pages();

    view.open(answer([row('x'.repeat(rowLength * 10))]));

    expect(view.range).toBeNull();
  });

  it('splits a list of selected rows', () => {
    const view = pages();

    const first = view.open(rows(8));

    expect(textOf(first)).toBe(JSON.stringify(rows(first.rows.split('"name"').length - 1), null, 2));
    expect(view.range!.first).toBe(1);
    expect(view.range!.total).toBe(8);
  });

  it('keeps the boundaries of the parts when rows are added', () => {
    const view = pages();
    const loaded = rows(8);
    view.open(answer(loaded));
    view.next();
    view.next();
    expect(view.range).toEqual({ first: 7, last: 8, total: 8 });

    // the last part was not full: it takes the next row
    expect(names(view.grow(answer([...loaded, ...rows(4)])))).toEqual(['Name 7', 'Name 8', 'Name 1']);
    expect(view.range).toEqual({ first: 7, last: 9, total: 12 });
    expect(names(view.previous())).toEqual(['Name 4', 'Name 5', 'Name 6']);
    expect(names(view.previous())).toEqual(['Name 1', 'Name 2', 'Name 3']);
  });

  it('splits a whole result that grows too long', () => {
    const view = pages();
    view.open(answer(rows(4)));
    expect(view.range).toBeNull();

    view.grow(answer(rows(8)));

    expect(view.range).toEqual({ first: 1, last: 3, total: 8 });
  });

  it('starts at the first part of another result', () => {
    const view = pages();
    view.open(answer(rows(8)));
    view.next();

    expect(names(view.open(answer(rows(2))))).toEqual(['Name 1', 'Name 2']);
    expect(view.range).toBeNull();
  });
});
