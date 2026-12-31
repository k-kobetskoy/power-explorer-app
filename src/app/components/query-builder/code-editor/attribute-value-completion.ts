import { Completion, CompletionContext, CompletionResult, CompletionSource, closeCompletion } from '@codemirror/autocomplete';
import { syntaxTree } from '@codemirror/language';
import { EditorState } from '@codemirror/state';
import { Observable, combineLatest, of, take, timeout } from 'rxjs';
import { AttributeData } from '../models/constants/attribute-data';
import { LinkTypeOptions } from '../models/constants/ui/link-type-options';
import { EntityNameScope, EntitySite, entityNameSiteProblem, findEntitySiteNamedBy } from '../models/entity-name-rule';
import { AttributeValidatorId, NODE_TYPES, NodeTag, isNodeTag } from '../models/node-types';
import { FILTER_TYPES } from '../models/constants/ui/filter-static-data';
import { SQL_OPTIONS, UNION_HINT } from '../models/constants/ui/sql-options';

type SyntaxNode = ReturnType<typeof syntaxTree>['topNode'];

const QUOTES = ['"', "'"];

const BOOLEAN_VALUES = ['true', 'false'];

/** The list an attribute gets from the validator the registry names for it. */
const VALUES_BY_VALIDATOR: Partial<Record<AttributeValidatorId, readonly string[]>> = {
  conditionOperator: AttributeData.CompletionConditionOperators,
  linkType: LinkTypeOptions,
  filterType: FILTER_TYPES,
  filterHint: [UNION_HINT],
  aggregateFunction: AttributeData.AggregateFuncNames,
  dateGrouping: AttributeData.DateGroupingNames,
  boolean: BOOLEAN_VALUES
};

/**
 * Boolean flags the registry gives no `boolean` validator, so their list cannot come from `VALUES_BY_VALIDATOR`.
 * Each one is described as a boolean on its Microsoft Learn FetchXML reference page. Adding a validator would
 * change how queries are checked, so it is not done here.
 */
const BOOLEAN_FLAGS_WITHOUT_VALIDATOR: Partial<Record<NodeTag, readonly string[]>> = {
  fetch: ['returntotalrecordcount', 'aggregate', 'distinct', 'latematerialize', 'useraworderby']
};

/** Attributes that hold several values with commas between them: the editor offers one item at a time. */
const LIST_VALUES: Partial<Record<NodeTag, Record<string, readonly string[]>>> = {
  fetch: { options: SQL_OPTIONS }
};

/** The values the editor offers for `<tag attributeName="...">`, or undefined when the attribute has no fixed list. */
export function attributeValues(tag: string, attributeName: string): readonly string[] | undefined {
  if (!isNodeTag(tag)) return undefined;
  if (BOOLEAN_FLAGS_WITHOUT_VALIDATOR[tag]?.includes(attributeName)) return BOOLEAN_VALUES;
  if (LIST_VALUES[tag]?.[attributeName]) return LIST_VALUES[tag][attributeName];

  const attribute = NODE_TYPES[tag].attributes.find(candidate => candidate.name === attributeName);
  for (const validator of attribute?.validators ?? []) {
    const values = VALUES_BY_VALIDATOR[validator];
    if (values) return values;
  }
  return undefined;
}

/**
 * The last attribute that starts before the cursor, found in the syntax tree of the editor text (which may not be
 * parsed into the query yet). It is found through the tag, not through the node under the cursor: right after an
 * equals sign with no value the parser puts error nodes there that do not belong to the attribute.
 */
function attributeBefore(context: CompletionContext): SyntaxNode | null {
  for (let node: SyntaxNode | null = syntaxTree(context.state).resolveInner(context.pos, -1); node; node = node.parent) {
    if (node.name === 'OpenTag' || node.name === 'SelfClosingTag') {
      return node.getChildren('Attribute').filter(attribute => attribute.from < context.pos).pop() ?? null;
    }
  }
  return null;
}

/** A name from the metadata of the active environment: the logical name is what the query holds. */
export interface NameSuggestion {
  logicalName: string;
  displayName: string;
}

/**
 * Names of the active environment. Each call emits once: the names, or null when there are none to offer
 * (no environment, a failed load, an entity that is not in the entity list). It may stay silent while a sign-in
 * is required.
 */
export interface MetadataNames {
  entities(): Observable<NameSuggestion[] | null>;
  /** The columns of an entity; `forJoin` gives the columns that `from` and `to` of a link-entity can use. */
  columns(entityName: string, forJoin: boolean): Observable<NameSuggestion[] | null>;
  /** Absent when nothing filters the names. */
  readonly filter?: NameFilter;
}

export interface HiddenNames {
  /** Logical names (lower case) the filter of the lists leaves out. */
  hidden: ReadonlySet<string>;
  /** What filters them, for the row that says so. */
  name: string;
}

export interface NameFilter {
  /** For the tables (`table` null) or the columns of a table, as it is known now. */
  hidden(table: string | null): Observable<HiddenNames>;
  /** Opens the dialog of the filter. */
  open(): void;
}

/** The type of the last row of a list of names, which leads to the filter that shortens it. */
export const LIST_FILTER_COMPLETION = 'list-filter';

/** How long a suggestion waits for metadata. The request goes on and reaches the cache, so the next one is fast. */
const METADATA_WAIT_MS = 10000;

const ENTITY_TAGS = ['entity', 'link-entity'];

type NameTarget = { kind: 'entity' } | { kind: 'column'; owner: ColumnOwner; forJoin: boolean };
type ColumnOwner = 'enclosing' | 'ownName' | 'entityname';

/** What a name from the metadata fills in `<tag attributeName="...">`, or undefined when it fills nothing. */
function nameTarget(tag: string, attributeName: string): NameTarget | undefined {
  if (ENTITY_TAGS.includes(tag) && attributeName === 'name') return { kind: 'entity' };
  if (tag === 'attribute' && attributeName === 'name') return { kind: 'column', owner: 'enclosing', forJoin: false };
  if ((tag === 'condition' || tag === 'order') && attributeName === 'attribute') {
    return { kind: 'column', owner: 'entityname', forJoin: false };
  }
  if (tag === 'link-entity' && attributeName === 'from') return { kind: 'column', owner: 'ownName', forJoin: true };
  if (tag === 'link-entity' && attributeName === 'to') return { kind: 'column', owner: 'enclosing', forJoin: true };
  return undefined;
}

function elementTag(element: SyntaxNode): SyntaxNode | null {
  return element.getChild('OpenTag') ?? element.getChild('SelfClosingTag');
}

function tagNameOf(state: EditorState, tag: SyntaxNode | null): string {
  const name = tag?.getChild('TagName');
  return name ? state.doc.sliceString(name.from, name.to) : '';
}

/** The text of a closed value; null when the attribute is missing or its quote is not closed. */
function attributeText(state: EditorState, tag: SyntaxNode | null, attributeName: string): string | null {
  for (const attribute of tag?.getChildren('Attribute') ?? []) {
    const name = attribute.getChild('AttributeName');
    if (!name || state.doc.sliceString(name.from, name.to) !== attributeName) continue;

    const value = attribute.getChild('AttributeValue');
    const text = value ? state.doc.sliceString(value.from, value.to) : '';
    if (!QUOTES.includes(text[0])) return text;
    return isClosed(text) ? text.slice(1, -1) : null;
  }
  return null;
}

/** A value that runs over a line or a tag is an unclosed quote that the parser joined with the text below it. */
function isClosed(valueWithQuotes: string): boolean {
  return valueWithQuotes.length >= 2 && valueWithQuotes.endsWith(valueWithQuotes[0]) && !/[\n<]/.test(valueWithQuotes);
}

/** The nearest entity or link-entity above an element. Other elements on the way, such as filter, are skipped. */
function enclosingEntity(state: EditorState, element: SyntaxNode): SyntaxNode | null {
  for (let parent = element.parent; parent; parent = parent.parent) {
    if (parent.name === 'Element' && ENTITY_TAGS.includes(tagNameOf(state, elementTag(parent)))) return parent;
  }
  return null;
}

/** The nearest element above an element; the elements of the syntax tree are not its direct parents. */
function parentElement(element: SyntaxNode): SyntaxNode | null {
  for (let parent = element.parent; parent; parent = parent.parent) {
    if (parent.name === 'Element') return parent;
  }
  return null;
}

/**
 * The elements as the `entityname` rule sees them (models/entity-name-rule.ts): the same data a query node gives.
 * One element is always one object: the rule tells the queries apart by their links.
 */
function sitesOf(state: EditorState): (element: SyntaxNode) => EntitySite {
  const sites = new Map<number, EntitySite>();
  const siteOf = (element: SyntaxNode): EntitySite => {
    let site = sites.get(element.from);
    if (!site) {
      const tag = elementTag(element);
      site = {
        tag: tagNameOf(state, tag),
        linkType: (attributeText(state, tag, 'link-type') ?? '').trim(),
        name: attributeText(state, tag, 'name') ?? '',
        alias: attributeText(state, tag, 'alias') ?? '',
        get parent() {
          const parent = parentElement(element);
          return parent && siteOf(parent);
        }
      };
      sites.set(element.from, site);
    }
    return site;
  };
  return siteOf;
}

/**
 * The entity whose columns an `entityname` asks for: the one the form finds, by the same rule (models/entity-name-rule.ts).
 * Null when the form reports an error for that `entityname`, so that the list stays empty.
 */
function entityNamedBy(state: EditorState, holder: SyntaxNode, entityName: string): string | null {
  const siteOf = sitesOf(state);
  const sites: EntitySite[] = [];
  syntaxTree(state).iterate({
    enter: node => {
      if (node.name === 'Element' && ENTITY_TAGS.includes(tagNameOf(state, elementTag(node.node)))) {
        sites.push(siteOf(node.node));
      }
    }
  });
  const links = sites.filter(site => site.tag === 'link-entity');
  const scope: EntityNameScope = {
    holder: siteOf(holder),
    main: sites.find(site => site.tag === 'entity') ?? null,
    links,
    allLinks: links
  };
  return entityNameSiteProblem(scope, entityName) ? null : findEntitySiteNamedBy(scope, entityName)?.name || null;
}

/** The entity whose columns the attribute under the cursor names, or null when the text names none. */
function columnOwnerName(state: EditorState, tag: SyntaxNode, owner: ColumnOwner): string | null {
  const element = tag.parent;
  if (!element) return null;

  if (owner === 'ownName') return attributeText(state, tag, 'name') || null;
  if (owner === 'entityname') {
    const entityName = attributeText(state, tag, 'entityname');
    if (entityName) return entityNamedBy(state, element, entityName);
  }
  const entity = enclosingEntity(state, element);
  return entity ? attributeText(state, elementTag(entity), 'name') || null : null;
}

/** The first value of the stream, or null when the wait is aborted, takes too long or fails. */
function firstValue<T>(source$: Observable<T | null>, context: CompletionContext, waitMs: number): Promise<T | null> {
  return new Promise(resolve => {
    const subscription = source$.pipe(take(1), timeout(waitMs)).subscribe({
      next: resolve,
      error: () => resolve(null),
      complete: () => resolve(null)
    });
    context.addEventListener('abort', () => {
      subscription.unsubscribe();
      resolve(null);
    }, { onDocChange: true });
  });
}

function namesFor(names: MetadataNames, target: NameTarget, owner: string | null): Observable<NameSuggestion[] | null> | null {
  if (target.kind === 'entity') return names.entities();
  return owner ? names.columns(owner, target.forJoin) : null;
}

const VALUE_CHARACTER = /[\w.-]/;

/** A value that can be offered: the text that is inserted and, next to it, a name that helps to find it. */
interface CompletionValue {
  value: string;
  detail?: string;
}

/**
 * Completes the value of an attribute from a fixed list or, when `names` is given, from the entity and column names
 * of the active environment. The built-in completion of `lang-xml` is not used for this: it keeps the rest of the
 * old value and the wrong quote, for example `operator="eq"ot-null"`. This source replaces the whole value, keeps
 * the quote type and adds the quotes when they are missing. Fixed lists need no environment and answer at once.
 */
export function createAttributeValueCompletion(names?: MetadataNames, waitMs = METADATA_WAIT_MS): CompletionSource {
  return context => completeAttributeValue(context, names, waitMs);
}

export const attributeValueCompletion: CompletionSource = createAttributeValueCompletion();

function completeAttributeValue(
  context: CompletionContext,
  names: MetadataNames | undefined,
  waitMs: number
): CompletionResult | null | Promise<CompletionResult | null> {
  const attribute = attributeBefore(context);
  const equalsSign = attribute?.getChild('Is');
  if (!attribute || !equalsSign || context.pos < equalsSign.to) return null;

  const { doc } = context.state;
  const tagNode = attribute.parent;
  const tagName = tagNode?.getChild('TagName');
  const attributeName = attribute.getChild('AttributeName');
  if (!tagNode || !tagName || !attributeName) return null;

  const tag = doc.sliceString(tagName.from, tagName.to);
  const name = doc.sliceString(attributeName.from, attributeName.to);
  const fixedValues = attributeValues(tag, name);
  const target = fixedValues || !names ? undefined : nameTarget(tag, name);
  if (!fixedValues && !target) return null;

  let valueStart = equalsSign.to;
  while (valueStart < context.pos && /\s/.test(doc.sliceString(valueStart, valueStart + 1))) valueStart++;

  const opening = doc.sliceString(valueStart, valueStart + 1);
  const quoted = QUOTES.includes(opening);
  const quote = quoted ? opening : '"';

  // With the cursor in front of the opening quote the quote stays in the range, so the pick has to bring it back
  const beforeQuote = quoted && context.pos === valueStart;
  let from = quoted && !beforeQuote ? valueStart + 1 : valueStart;
  let to = context.pos;
  let closed = false;
  if (quoted) {
    const valueNode = attribute.getChild('AttributeValue');
    const text = valueNode ? doc.sliceString(valueNode.from, valueNode.to) : opening;
    closed = isClosed(text);
    if (closed) {
      const closingQuote = valueNode!.to - 1;
      if (context.pos > closingQuote) return null;
      to = closingQuote;
    }
  }
  if (!closed) {
    if (beforeQuote) return null;
    while (VALUE_CHARACTER.test(doc.sliceString(to, to + 1))) to++;
  }
  from = Math.min(from, context.pos);
  if (!quoted && !/^[\w.-]*$/.test(doc.sliceString(from, context.pos))) return null;

  // In a list the pick replaces the item under the cursor, and the other items are not offered again
  let others: string[] = [];
  if (quoted && !beforeQuote && isNodeTag(tag) && LIST_VALUES[tag]?.[name]) {
    const item = listItemAt(doc.sliceString(from, to), context.pos - from);
    others = item.others;
    to = from + item.to;
    from += item.from;
  }
  // A closing quote is added only after the last item of a value that is not closed
  const closing = quoted && closed ? '' : quote;

  const option = (candidate: CompletionValue, type: string): Completion => ({
    label: candidate.value,
    detail: candidate.detail || undefined,
    type,
    apply: (quoted && !beforeQuote ? '' : quote) + candidate.value + closing
  });
  const matching = (values: readonly CompletionValue[]) => matchingValues(values, doc.sliceString(from, context.pos));
  const result = (values: readonly CompletionValue[], type: string): CompletionResult =>
    ({ from, to, filter: false, options: matching(values).map(candidate => option(candidate, type)) });

  if (fixedValues) return result(fixedValues.filter(value => !others.includes(value)).map(value => ({ value })), 'enum');

  if (!target || !names) return null;

  const owner = target.kind === 'column' ? columnOwnerName(context.state, tagNode, target.owner) : null;
  const suggestions$ = namesFor(names, target, owner);
  if (!suggestions$) return null;
  const type = target.kind === 'entity' ? 'class' : 'property';
  const { filter } = names;
  const hidden$: Observable<HiddenNames | null> = filter ? filter.hidden(owner) : of(null);
  return firstValue(combineLatest([suggestions$, hidden$]), context, waitMs).then(answer => {
    const [suggestions, filtered] = answer ?? [null, null];
    if (!suggestions) return null;

    const values = suggestions.map(({ logicalName, displayName }) => ({ value: logicalName, detail: displayName }));
    if (!filter || !filtered?.hidden.size) return result(values, type);

    // The value the attribute holds stays in the list
    const current = doc.sliceString(from, to).toLowerCase();
    const found = matching(values);
    const shown = found.filter(({ value }) => value.toLowerCase() === current || !filtered.hidden.has(value.toLowerCase()));
    const options = shown.map(candidate => option(candidate, type));
    if (shown.length < found.length) {
      options.push({
        label: `${filtered.name} hides ${(found.length - shown.length).toLocaleString('en-US')} more`,
        type: LIST_FILTER_COMPLETION,
        apply: view => {
          closeCompletion(view);
          filter.open();
        }
      });
    }
    return { from, to, filter: false, options };
  });
}

/** The item of a list with commas that holds the position, and the other items. Spaces stay outside the item. */
function listItemAt(list: string, position: number): { from: number; to: number; others: string[] } {
  const start = list.lastIndexOf(',', position - 1) + 1;
  const comma = list.indexOf(',', position);
  const end = comma < 0 ? list.length : comma;
  const from = start + (/^\s*/.exec(list.slice(start, position))?.[0].length ?? 0);
  const others = [...list.slice(0, start).split(','), ...list.slice(end).split(',')].map(item => item.trim()).filter(Boolean);
  return { from, to: end, others };
}

/**
 * The values that fit the text before the cursor, the ones that start with it first. The built-in filter of the
 * editor is not used: it compares the text of the whole range that a pick replaces, so a value that is already
 * there would hide every other value. A text that already is a whole value narrows nothing: it is the value the
 * user wants to replace.
 */
function matchingValues(values: readonly CompletionValue[], typed: string): readonly CompletionValue[] {
  const text = typed.toLowerCase();
  if (!text) return values;

  const startsWith = values.filter(({ value }) => value.toLowerCase().startsWith(text));
  const rest = values.filter(candidate => !startsWith.includes(candidate));
  if (values.some(({ value }) => value.toLowerCase() === text)) return [...startsWith, ...rest];

  return [...startsWith, ...rest.filter(({ value, detail }) =>
    value.toLowerCase().includes(text) || !!detail?.toLowerCase().includes(text))];
}
