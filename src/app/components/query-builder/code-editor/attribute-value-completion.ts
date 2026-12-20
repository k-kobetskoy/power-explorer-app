import { CompletionContext, CompletionResult, CompletionSource } from '@codemirror/autocomplete';
import { syntaxTree } from '@codemirror/language';
import { AttributeData } from '../models/constants/attribute-data';
import { LinkTypeOptions } from '../models/constants/ui/link-type-options';
import { AttributeValidatorId, NODE_TYPES, NodeTag, isNodeTag } from '../models/node-types';
import { FILTER_TYPES } from '../services/attribute-services/validators/attributes/filter-type-validator.service';

type SyntaxNode = ReturnType<typeof syntaxTree>['topNode'];

const BOOLEAN_VALUES = ['true', 'false'];

/** The list an attribute gets from the validator the registry names for it. */
const VALUES_BY_VALIDATOR: Partial<Record<AttributeValidatorId, readonly string[]>> = {
  conditionOperator: AttributeData.ConditionOperators,
  linkType: LinkTypeOptions,
  filterType: FILTER_TYPES,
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

/** The values the editor offers for `<tag attributeName="...">`, or undefined when the attribute has no fixed list. */
export function attributeValues(tag: string, attributeName: string): readonly string[] | undefined {
  if (!isNodeTag(tag)) return undefined;
  if (BOOLEAN_FLAGS_WITHOUT_VALIDATOR[tag]?.includes(attributeName)) return BOOLEAN_VALUES;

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
  for (let node = syntaxTree(context.state).resolveInner(context.pos, -1); node; node = node.parent) {
    if (node.name === 'OpenTag' || node.name === 'SelfClosingTag') {
      return node.getChildren('Attribute').filter(attribute => attribute.from < context.pos).pop() ?? null;
    }
  }
  return null;
}

const VALUE_CHARACTER = /[\w.-]/;
const QUOTES = ['"', "'"];

/**
 * Completes the value of an attribute from a fixed list. The built-in completion of `lang-xml` is not used for
 * this: it keeps the rest of the old value and the wrong quote, for example `operator="eq"ot-null"`. This source
 * replaces the whole value, keeps the quote type and adds the quotes when they are missing.
 */
export const attributeValueCompletion: CompletionSource = (context: CompletionContext): CompletionResult | null => {
  const attribute = attributeBefore(context);
  const equalsSign = attribute?.getChild('Is');
  if (!attribute || !equalsSign || context.pos < equalsSign.to) return null;

  const { doc } = context.state;
  const tagNode = attribute.parent;
  const tagName = tagNode?.getChild('TagName');
  const attributeName = attribute.getChild('AttributeName');
  if (!tagName || !attributeName) return null;

  const values = attributeValues(
    doc.sliceString(tagName.from, tagName.to),
    doc.sliceString(attributeName.from, attributeName.to));
  if (!values) return null;

  let valueStart = equalsSign.to;
  while (valueStart < context.pos && /\s/.test(doc.sliceString(valueStart, valueStart + 1))) valueStart++;

  const opening = doc.sliceString(valueStart, valueStart + 1);
  const quoted = QUOTES.includes(opening);
  const quote = quoted ? opening : '"';

  // With the cursor in front of the opening quote the quote stays in the range, so the pick has to bring it back
  const beforeQuote = quoted && context.pos === valueStart;
  let from = quoted && !beforeQuote ? valueStart + 1 : valueStart;
  let to: number;
  let closed = false;
  if (quoted) {
    const valueNode = attribute.getChild('AttributeValue');
    const text = valueNode ? doc.sliceString(valueNode.from, valueNode.to) : opening;
    // A value that runs over a line or a tag is an unclosed quote that the parser joined with the text below it
    closed = text.length >= 2 && text.endsWith(opening) && !/[\n<]/.test(text);
    if (closed) {
      const closingQuote = valueNode.to - 1;
      if (context.pos > closingQuote) return null;
      to = closingQuote;
    }
  }
  if (!closed) {
    if (beforeQuote) return null;
    to = context.pos;
    while (VALUE_CHARACTER.test(doc.sliceString(to, to + 1))) to++;
  }
  from = Math.min(from, context.pos);
  if (!quoted && !/^[\w.-]*$/.test(doc.sliceString(from, context.pos))) return null;

  return {
    from,
    to,
    filter: false,
    options: matchingValues(values, doc.sliceString(from, context.pos)).map(value => ({
      label: value,
      type: 'enum',
      apply: (quoted && !beforeQuote ? '' : quote) + value + (quoted && closed ? '' : quote)
    }))
  };
};

/**
 * The values that fit the text before the cursor, the ones that start with it first. The built-in filter of the
 * editor is not used: it compares the text of the whole range that a pick replaces, so a value that is already
 * there would hide every other value. A text that already is a whole value narrows nothing: it is the value the
 * user wants to replace.
 */
function matchingValues(values: readonly string[], typed: string): readonly string[] {
  const text = typed.toLowerCase();
  if (!text) return values;

  const startsWith = values.filter(value => value.startsWith(text));
  if (values.includes(text)) return [...startsWith, ...values.filter(value => !value.startsWith(text))];

  return [...startsWith, ...values.filter(value => !value.startsWith(text) && value.includes(text))];
}
