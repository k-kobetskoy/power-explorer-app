/** The alias the app gives a new link-entity, by the setting "Alias of a new link". */
export type LinkAliasMode = 'none' | 'short' | 'table';

/** The first word of a custom table is the prefix of its publisher. */
function wordsOf(table: string): string[] {
  const words = table.toLowerCase().split('_').filter(Boolean);
  return words.length > 1 ? words.slice(1) : words;
}

function shortAlias(table: string): string {
  const words = wordsOf(table);
  return words.length > 1 ? words.map(word => word[0]).join('') : words[0]?.slice(0, 3) ?? '';
}

const VALID_ALIAS = /^[A-Za-z_][A-Za-z0-9_.]*$/;

/**
 * The alias of a link to the table, with a number when the name is taken. Empty when the mode gives none, or when the
 * text of the table is not a name. A taken name is compared in any case.
 */
export function linkAliasFor(table: string, mode: LinkAliasMode, taken: Iterable<string>): string {
  if (mode === 'none' || !VALID_ALIAS.test(table)) return '';

  const short = mode === 'short' ? shortAlias(table) : '';
  // A short form can start with a digit, which no alias does
  const base = VALID_ALIAS.test(short) ? short : table;

  const used = new Set([...taken].map(name => name.toLowerCase()));
  let alias = base;
  for (let number = 2; used.has(alias.toLowerCase()); number++) {
    alias = `${base}${number}`;
  }
  return alias;
}
