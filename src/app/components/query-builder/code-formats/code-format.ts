/**
 * A query as code. A format says the whole query or gives the reasons it cannot: it never leaves a part out.
 * Plain functions over plain data, as core/: the panel, and later other pages, call them.
 */
import { Lookup, Metadata, MetadataKey } from '../core/metadata';
import { ModelNode } from '../core/model-node';

export interface CodePart {
  /** Only a format with several parts names them. */
  readonly title?: string;
  readonly text: string;
  /** A long line is wrapped, not scrolled. */
  readonly wrap: boolean;
}

export interface CodeReason {
  readonly nodeId: string;
  /** One sentence that names what is missing. */
  readonly message: string;
}

/** A list of the environment that the code needs for its values, and that is not loaded. */
export interface CodeNeed {
  readonly key: MetadataKey;
  readonly lookup: Lookup<unknown>;
}

export type CodeResult =
  | { readonly kind: 'code'; readonly parts: readonly CodePart[] }
  | { readonly kind: 'reasons'; readonly reasons: readonly CodeReason[] }
  | { readonly kind: 'needs'; readonly needs: readonly CodeNeed[] };

/** How a date with a time and no time zone is written: as UTC, or for the time zone of the user. */
export type DateZone = 'utc' | 'user';

export interface CodeContext {
  readonly dateZone: DateZone;
  readonly metadata: Metadata;
  /** The address of the environment of the query, null without one. */
  readonly environmentUrl: string | null;
}

export interface CodeNotice {
  readonly severity: 'warning' | 'info';
  readonly text: string;
}

export type CodeFormatId =
  | 'fetch-expression' | 'query-expression' | 'javascript' | 'pac' | 'web-api' | 'power-automate' | 'sql';

/** What the panel says when a format or a part of it has no code. */
export interface CodeTexts {
  /** The end of "Fix 2 errors to see ...". */
  readonly subject: string;
  /** The title and the lines over the reasons. An empty title shows the reasons alone. */
  readonly cannot: { readonly title: string; readonly lines: readonly string[] };
  /** What the column lists are called here. */
  readonly columnLists: string;
  /** The request to sign in or to connect names the tables of the lists. */
  readonly namesTables?: true;
  /** Why the lists of the environment are needed. */
  readonly why: { readonly tables: string; readonly relationships: string; readonly columns: string; readonly timeZone?: string };
  /** A format that says what this one cannot. */
  readonly switchTo: { readonly id: CodeFormatId; readonly label: string } | null;
}

interface FormatDescription {
  readonly id: CodeFormatId;
  readonly label: string;
  /** The code says what the query means, so a query with errors has none. The other formats give its FetchXML as it is. */
  readonly needsValidQuery?: true;
  /** Needed by a format that can have no code. */
  readonly texts?: CodeTexts;
}

/** A format with one text of code. */
export interface SingleCodeFormat extends FormatDescription {
  convert(tree: ModelNode, context: CodeContext): CodeResult;
  /** What to know about code that is shown. */
  notices?(parts: readonly CodePart[], context: CodeContext): readonly CodeNotice[];
}

/** A titled part that is copied by itself and has a state of its own. */
export interface CodeSection {
  readonly title: string;
  readonly hint?: string;
  /** Null when the query has errors and this part says what the query means. */
  readonly result: CodeResult | null;
  readonly texts: CodeTexts;
  readonly notices?: readonly CodeNotice[];
}

/** A line between the sections. */
export interface CodeNote {
  readonly note: string;
}

export type CodeLayout =
  | { readonly kind: 'sections'; readonly notices: readonly CodeNotice[]; readonly sections: readonly (CodeSection | CodeNote)[] }
  /** One message for the whole panel. */
  | { readonly kind: 'message'; readonly title: string; readonly lines: readonly string[] }
  /** The whole panel waits for these lists. */
  | { readonly kind: 'needs'; readonly needs: readonly CodeNeed[]; readonly texts: CodeTexts };

/** A format with several parts. */
export interface SectionedCodeFormat extends FormatDescription {
  layout(tree: ModelNode, context: CodeContext, errorCount: number): CodeLayout;
}

export type CodeFormat = SingleCodeFormat | SectionedCodeFormat;

export const isSectioned = (format: CodeFormat): format is SectionedCodeFormat => 'layout' in format;

export function codeOf(text: string, wrap = false): CodeResult {
  return { kind: 'code', parts: [{ text, wrap }] };
}
