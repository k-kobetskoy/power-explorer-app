import { ensureSyntaxTree } from '@codemirror/language';
import { EditorState } from '@codemirror/state';
import { SyntaxNode } from '@lezer/common';
import { NodeTag, NODE_TYPES, isAllowedXmlAttribute, isNodeTag } from '../../models/node-types';

export const PARSER_NODE_NAMES = {
  document: 'Document',
  element: 'Element',
  openTag: 'OpenTag',
  closeTag: 'CloseTag',
  selfClosingTag: 'SelfClosingTag',
  tagName: 'TagName',
  attribute: 'Attribute',
  attributeName: 'AttributeName',
  attributeValue: 'AttributeValue',
  text: 'Text',
  entityReference: 'EntityReference',
  characterReference: 'CharacterReference',
  cdata: 'Cdata',
  mismatchedCloseTag: 'MismatchedCloseTag',
  missingCloseTag: 'MissingCloseTag',
};

/** Longest time the reader may spend finishing the editor's syntax tree before it gives up. */
const DEFAULT_SYNTAX_TREE_TIMEOUT_MS = 2000;

const NAMED_ENTITIES: { [name: string]: string } = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: '\'',
};

/** An element of the editor text, read from the syntax tree before any query node is created. */
export interface ParsedElement {
  tagName: NodeTag;
  nodeName: string;
  attributes: { name: string, value: string }[];
  text: string;
  children: ParsedElement[];
}

export interface FetchXmlDiagnostic {
  /** Range in the document. Zero length for a problem that has no place in the text. */
  from: number;
  to: number;
  /** Without the position: the caller adds it where it wants one (Parse adds the line). */
  message: string;
  severity: 'error' | 'warning';
  /** The problem is about the text as a whole, not a place in it: no line number is shown. */
  global?: boolean;
}

export interface FetchXmlReadResult {
  /** The query, or null when the text has an error or is empty. Warnings do not stop it. */
  root: ParsedElement | null;
  diagnostics: FetchXmlDiagnostic[];
}

export interface FetchXmlReadOptions {
  /**
   * What an attribute that FetchXML does not have on its element is: an error (the default) or a warning.
   * As a warning the attribute stays in the result, to be kept as it is.
   */
  unknownAttributes?: 'error' | 'warning';
  /** Longest time to wait for the syntax tree. */
  timeoutMs?: number;
}

/** Decodes the five predefined XML entities and numeric character references; anything else stays as is. */
export function decodeXmlEntities(text: string): string {
  return text.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z]+);/g, (reference, body: string) => {
    if (body[0] === '#') {
      const codePoint = body[1] === 'x' || body[1] === 'X' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      try {
        return String.fromCodePoint(codePoint);
      } catch {
        return reference;
      }
    }

    return NAMED_ENTITIES[body] ?? reference;
  });
}

/**
 * Reads the FetchXML in the editor into a plain structure and the list of what is wrong with it, without
 * touching the query. The one reader behind both Parse and the editor linter, so they say the same.
 */
export function readFetchXml(state: EditorState, options: FetchXmlReadOptions = {}): FetchXmlReadResult {
  const diagnostics: FetchXmlDiagnostic[] = [];

  // Nothing to read is not a mistake in the text: Parse says there is no FetchXML, the linter stays quiet
  if (!state.doc.toString().trim()) {
    return { root: null, diagnostics };
  }

  const tree = ensureSyntaxTree(state, state.doc.length, options.timeoutMs ?? DEFAULT_SYNTAX_TREE_TIMEOUT_MS);

  if (!tree) {
    diagnostics.push({ from: 0, to: 0, message: 'The text is too large to parse.', severity: 'error', global: true });
    return { root: null, diagnostics };
  }

  collectSyntaxErrors(state, tree.topNode, diagnostics);
  collectTextOutsideRoot(state, tree.topNode, diagnostics);

  const rootElements = tree.topNode.getChildren(PARSER_NODE_NAMES.element);

  if (rootElements.length === 0) {
    return { root: null, diagnostics };
  }

  if (rootElements.length > 1) {
    diagnostics.push(error(rootElements[1].from, rootElements[1].to, 'only one root element is allowed.'));
  }

  const root = readElement(state, rootElements[0], diagnostics, options.unknownAttributes ?? 'error');

  return { root: diagnostics.some(d => d.severity === 'error') ? null : root, diagnostics };
}

function error(from: number, to: number, message: string): FetchXmlDiagnostic {
  return { from, to, message, severity: 'error' };
}

function collectSyntaxErrors(state: EditorState, topNode: SyntaxNode, diagnostics: FetchXmlDiagnostic[]): void {
  const cursor = topNode.cursor();

  do {
    const node = cursor.node;

    if (node.type.isError) {
      diagnostics.push(error(node.from, node.to, 'syntax error.'));
    } else if (node.name === PARSER_NODE_NAMES.mismatchedCloseTag) {
      diagnostics.push(error(node.from, node.to, `closing tag ${state.sliceDoc(node.from, node.to)} does not match the open tag.`));
    } else if (node.name === PARSER_NODE_NAMES.entityReference && !isPredefinedEntity(state.sliceDoc(node.from, node.to))) {
      diagnostics.push(error(node.from, node.to, `unknown entity ${state.sliceDoc(node.from, node.to)}.`));
    } else if (node.name === PARSER_NODE_NAMES.missingCloseTag) {
      diagnostics.push(error(node.from, node.to, 'missing closing tag.'));
    } else if (node.name === PARSER_NODE_NAMES.element) {
      const first = node.firstChild;
      const last = node.lastChild;

      if (first?.name === PARSER_NODE_NAMES.openTag && last?.name !== PARSER_NODE_NAMES.closeTag
        && last?.name !== PARSER_NODE_NAMES.mismatchedCloseTag && last?.name !== PARSER_NODE_NAMES.missingCloseTag) {
        diagnostics.push(error(first.from, first.to, 'missing closing tag.'));
      }
    }
  } while (cursor.next());
}

/** Text next to the root element would be silently dropped, so it is an error. */
function collectTextOutsideRoot(state: EditorState, topNode: SyntaxNode, diagnostics: FetchXmlDiagnostic[]): void {
  const textNodes = [PARSER_NODE_NAMES.text, PARSER_NODE_NAMES.entityReference,
    PARSER_NODE_NAMES.characterReference, PARSER_NODE_NAMES.cdata];

  for (let child = topNode.firstChild; child; child = child.nextSibling) {
    if (textNodes.includes(child.name) && state.sliceDoc(child.from, child.to).trim()) {
      diagnostics.push(error(child.from, child.to, 'text outside the root element.'));
      return;
    }
  }
}

function isPredefinedEntity(reference: string): boolean {
  return Object.prototype.hasOwnProperty.call(NAMED_ENTITIES, reference.slice(1, -1));
}

function readElement(
  state: EditorState,
  element: SyntaxNode,
  diagnostics: FetchXmlDiagnostic[],
  unknownAttributes: 'error' | 'warning'
): ParsedElement | null {
  const tag = element.firstChild;
  const tagNameNode = tag?.getChild(PARSER_NODE_NAMES.tagName);

  if (!tagNameNode) {
    diagnostics.push(error(element.from, tag?.to ?? element.to, 'missing tag name.'));
    return null;
  }

  const tagName = state.sliceDoc(tagNameNode.from, tagNameNode.to);

  if (!isNodeTag(tagName)) {
    diagnostics.push(error(tagNameNode.from, tagNameNode.to, `unknown tag <${tagName}>.`));
    return null;
  }

  const parsed: ParsedElement = {
    tagName,
    nodeName: NODE_TYPES[tagName].label,
    attributes: [],
    text: '',
    children: []
  };

  for (const attribute of tag.getChildren(PARSER_NODE_NAMES.attribute)) {
    const nameNode = attribute.getChild(PARSER_NODE_NAMES.attributeName);
    const valueNode = attribute.getChild(PARSER_NODE_NAMES.attributeValue);

    if (!nameNode || !valueNode) {
      diagnostics.push(error(attribute.from, attribute.to, 'attribute without a value.'));
      continue;
    }

    // Names are case-sensitive, as in XML
    const name = state.sliceDoc(nameNode.from, nameNode.to);

    if (!isAllowedXmlAttribute(tagName, name)) {
      diagnostics.push({
        from: nameNode.from,
        to: nameNode.to,
        message: `unknown attribute ${name} on <${tagName}>.`,
        severity: unknownAttributes
      });
    }

    parsed.attributes.push({
      name,
      value: decodeXmlEntities(removeQuotes(state.sliceDoc(valueNode.from, valueNode.to)))
    });
  }

  let text = '';

  for (let child = tag.nextSibling; child; child = child.nextSibling) {
    switch (child.name) {
      case PARSER_NODE_NAMES.element: {
        const parsedChild = readElement(state, child, diagnostics, unknownAttributes);
        if (parsedChild) {
          parsed.children.push(parsedChild);
        }
        break;
      }
      case PARSER_NODE_NAMES.text:
        text += state.sliceDoc(child.from, child.to);
        break;
      case PARSER_NODE_NAMES.entityReference:
      case PARSER_NODE_NAMES.characterReference:
        text += decodeXmlEntities(state.sliceDoc(child.from, child.to));
        break;
      case PARSER_NODE_NAMES.cdata:
        text += state.sliceDoc(child.from, child.to).replace(/^<!\[CDATA\[/, '').replace(/\]\]>$/, '');
        break;
    }
  }

  // Text is only meaningful inside <value>; elsewhere it is ignored, as before
  parsed.text = text.trim();

  return parsed;
}

function removeQuotes(str: string): string {
  if (str.length >= 2 && (str[0] === '"' || str[0] === '\'') && str[str.length - 1] === str[0]) {
    return str.slice(1, -1);
  }
  return str;
}
