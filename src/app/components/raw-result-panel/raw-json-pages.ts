/**
 * A result with a longer JSON of its rows than this is shown in parts. V8 cannot hold a string
 * of more than 536,870,888 characters.
 */
export const MAX_WHOLE_LENGTH = 200_000_000;
/** The longest JSON of the rows of one part. A longer row is a part of its own. */
export const MAX_PART_LENGTH = 20_000_000;

/** The JSON on screen is `head + rows + tail`. Rows added to a result only make `rows` longer. */
export interface JsonText {
  head: string;
  rows: string;
  tail: string;
}

/** The rows of a part, counted from 1 */
export interface RowRange {
  first: number;
  last: number;
  total: number;
}

/**
 * The JSON of a result: whole, or one part of its rows when the whole is too long. The rows are the list
 * of selected rows or the `value` of an answer. A part is filled from its first row until the next one does not fit,
 * so it stays the same when rows are added after it.
 */
export class RawJsonPages {
  private json: unknown = null;
  private rows: readonly unknown[] = [];
  /** The first row of every part seen so far, counted from 0 */
  private starts = [0];
  private index = 0;
  private end = 0;
  private isSplit = false;

  constructor(private readonly wholeLength = MAX_WHOLE_LENGTH, private readonly partLength = MAX_PART_LENGTH) {}

  /** Null while the whole result is in the text */
  get range(): RowRange | null {
    const start = this.starts[this.index];

    return start > 0 || this.end < this.rows.length ? { first: start + 1, last: this.end, total: this.rows.length } : null;
  }

  /** Another result: its first part */
  open(json: unknown): JsonText {
    this.starts = [0];
    this.index = 0;
    this.isSplit = false;

    return this.grow(json);
  }

  /** The same result with rows added at its end: the part on screen stays */
  grow(json: unknown): JsonText {
    this.json = json;
    this.rows = rowsOf(json);

    return this.render();
  }

  next(): JsonText {
    if (this.end < this.rows.length) {
      this.index++;
      this.starts[this.index] = this.end;
    }

    return this.render();
  }

  previous(): JsonText {
    this.index = Math.max(0, this.index - 1);

    return this.render();
  }

  private render(): JsonText {
    if (!this.rows.length) {
      this.end = 0;
      return { head: '', rows: '', tail: this.json ? JSON.stringify(this.json, null, 2) : '' };
    }

    const isList = Array.isArray(this.json);
    const indent = isList ? '  ' : '    ';
    const start = this.starts[this.index];
    let texts = rowTexts(this.rows, start, isList ? 1 : 2, this.isSplit ? this.partLength : this.wholeLength);

    if (!this.isSplit && texts.length < this.rows.length) {
      this.isSplit = true;
      texts = texts.slice(0, countWithin(texts, this.partLength));
    }
    this.end = start + texts.length;

    const [before, after] = isList ? ['', ''] : aroundValue(this.json as object);

    return {
      head: `${before}[`,
      rows: `\n${indent}${texts.join(`,\n${indent}`)}`,
      tail: `\n${indent.slice(2)}]${after}`
    };
  }
}

function rowsOf(json: unknown): readonly unknown[] {
  if (Array.isArray(json)) return json;

  const value = (json as { value?: unknown } | null)?.value;
  return Array.isArray(value) ? value : [];
}

/**
 * The rows from `start` as they stand `depth` levels deep in the JSON, without the indent of their first line:
 * as many as fit into `maxLength` and at least one.
 */
function rowTexts(rows: readonly unknown[], start: number, depth: 1 | 2, maxLength: number): string[] {
  const texts: string[] = [];
  let length = 0;

  for (let index = start; index < rows.length; index++) {
    // wrapped in lists, V8 indents the row itself: far faster than indenting its lines afterwards
    const text = depth === 1
      ? JSON.stringify([rows[index]], null, 2).slice('[\n  '.length, -'\n]'.length)
      : JSON.stringify([[rows[index]]], null, 2).slice('[\n  [\n    '.length, -'\n  ]\n]'.length);
    length += text.length;
    if (texts.length && length > maxLength) break;
    texts.push(text);
  }

  return texts;
}

function countWithin(texts: string[], maxLength: number): number {
  let length = 0;
  const count = texts.findIndex(text => (length += text.length) > maxLength);

  return count < 0 ? texts.length : Math.max(1, count);
}

/** The JSON of an answer before and after the list of its rows */
function aroundValue(answer: object): [string, string] {
  // only the list of the top level has this indent
  const [before, after] = JSON.stringify({ ...answer, value: [0] }, null, 2).split('"value": [\n    0\n  ]');

  return [`${before}"value": `, after];
}
