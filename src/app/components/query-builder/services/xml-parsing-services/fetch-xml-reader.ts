import { xml } from '@codemirror/lang-xml';
import { ensureSyntaxTree } from '@codemirror/language';
import { EditorState } from '@codemirror/state';
import { SyntaxNode } from '@lezer/common';
import { NodeTag, NODE_TAGS, NODE_TYPES, canBeTurnedOff, findAttributeType, holdsElementText, isAllowedXmlAttribute, isNodeTag } from '../../models/node-types';
import { isTurnedOffComment, turnedOffBody } from './turned-off-comment';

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
  comment: 'Comment',
  processingInstruction: 'ProcessingInst',
  doctype: 'DoctypeDecl',
  mismatchedCloseTag: 'MismatchedCloseTag',
  missingCloseTag: 'MissingCloseTag',
};

/** Longest time the reader may spend finishing the editor's syntax tree before it gives up. */
const DEFAULT_SYNTAX_TREE_TIMEOUT_MS = 2000;

/** Longest piece of ignored text that is quoted in a message. */
const IGNORED_TEXT_PREVIEW_LENGTH = 40;

const NAMED_ENTITIES: { [name: string]: string } = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: '\'',
};

/** The comments of an element while it is read, see ModelComments. */
export interface NodeComments {
  before: string[];
  after: string[];
  inside: string[];
}

/** An element of the editor text, read from the syntax tree before any query node is created. */
export interface ParsedElement {
  tagName: NodeTag;
  nodeName: string;
  attributes: { name: string, value: string }[];
  text: string;
  children: ParsedElement[];
  /** Absent when the element has no comments. */
  comments?: NodeComments;
  /** The element was written as an `off:` comment: it is in the query, turned off. */
  disabled?: boolean;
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
  /** The text of the warning is dropped by Parse, so Parse tells the user. A warning without it is kept in the query. */
  ignoredText?: boolean;
}

export interface FetchXmlReadResult {
  /** The query, or null when the text has an error or is empty. Warnings do not stop it. */
  root: ParsedElement | null;
  diagnostics: FetchXmlDiagnostic[];
}

/** A piece of a query, such as the elements on the clipboard. */
export interface FetchXmlFragment {
  elements: ParsedElement[];
  /** The text between the elements. It is dropped, see ignoredTextWarning. */
  ignored: TextRun[];
  /** Errors do not empty the elements: the caller decides what to do with them. */
  diagnostics: FetchXmlDiagnostic[];
}

/** Under which element one is read: its parent, none for the root of a query, or a fragment whose place the caller checks. */
type Place = ParsedElement | 'root' | 'fragment';

export interface FetchXmlReadOptions {
  /**
   * What an attribute that FetchXML does not have on its element is: an error (the default) or a warning.
   * As a warning the attribute stays in the result, to be kept as it is.
   */
  unknownAttributes?: 'error' | 'warning';
  /** Longest time to wait for the syntax tree. */
  timeoutMs?: number;
}

/** The message of a diagnostic with the line it is on. */
export function describeDiagnostic(state: EditorState, diagnostic: FetchXmlDiagnostic): string {
  return diagnostic.global ? diagnostic.message : `Line ${state.doc.lineAt(diagnostic.from).number}: ${diagnostic.message}`;
}

/** The first of the messages, and how many more there are. */
export function firstOfMessages(messages: readonly string[]): string {
  return messages.length > 1 ? `${messages[0]} (and ${messages.length - 1} more)` : messages[0];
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

/** Whether the code point is an XML Char: #x9 | #xA | #xD | #x20-#xD7FF | #xE000-#xFFFD | #x10000-#x10FFFF. */
function isXmlChar(codePoint: number): boolean {
  return codePoint === 0x9 || codePoint === 0xA || codePoint === 0xD
    || (codePoint >= 0x20 && codePoint <= 0xD7FF)
    || (codePoint >= 0xE000 && codePoint <= 0xFFFD)
    || (codePoint >= 0x10000 && codePoint <= 0x10FFFF);
}

/** The numeric character references in the text whose code point is not an XML Char. */
function findInvalidCharacterReferences(text: string): string[] {
  const invalid: string[] = [];

  for (const match of text.matchAll(/&#(x[0-9a-fA-F]+|[0-9]+);/g)) {
    const body = match[1];
    const codePoint = body[0] === 'x' ? parseInt(body.slice(1), 16) : parseInt(body, 10);

    if (!isXmlChar(codePoint)) {
      invalid.push(match[0]);
    }
  }

  return invalid;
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

  const root = readElement(state, rootElements[0], 'root', diagnostics, options.unknownAttributes ?? 'error');

  readTopLevel(state, tree.topNode, rootElements[0], root, diagnostics);

  return { root: diagnostics.some(d => d.severity === 'error') ? null : root, diagnostics };
}

/** Reads a few elements that stand on their own, as they would read inside another element. */
export function readFetchXmlFragment(state: EditorState, options: FetchXmlReadOptions = {}): FetchXmlFragment {
  const fragment: FetchXmlFragment = { elements: [], ignored: [], diagnostics: [] };
  const tree = ensureSyntaxTree(state, state.doc.length, options.timeoutMs ?? DEFAULT_SYNTAX_TREE_TIMEOUT_MS);

  if (!tree) {
    fragment.diagnostics.push({ from: 0, to: 0, message: 'The text is too large to parse.', severity: 'error', global: true });
    return fragment;
  }

  collectSyntaxErrors(state, tree.topNode, fragment.diagnostics);

  const { rest } = readContent(state, tree.topNode.firstChild, 'fragment', fragment.elements,
    run => fragment.ignored.push(run), fragment.diagnostics, options.unknownAttributes ?? 'error');
  const last = fragment.elements.at(-1);

  if (last) {
    addComment(last, 'after', rest);
  }

  return fragment;
}

function error(from: number, to: number, message: string): FetchXmlDiagnostic {
  return { from, to, message, severity: 'error' };
}

/**
 * The text of a comment, as written between the markers. The one place that reads a comment from a syntax node.
 */
function readComment(state: EditorState, node: SyntaxNode): string {
  const raw = state.sliceDoc(node.from, node.to);
  return raw.replace(/^<!--/, '').replace(/-->$/, '');
}

/**
 * A comment that starts with `off:` and holds exactly one element that FetchXML lets be turned off is that element,
 * turned off. Any other comment, also one that starts with the marker, stays a plain comment. What is wrong with the
 * element inside is reported on the comment: its text is not part of the document.
 */
function readTurnedOff(
  state: EditorState,
  comment: SyntaxNode,
  parent: Place,
  diagnostics: FetchXmlDiagnostic[],
  unknownAttributes: 'error' | 'warning'
): ParsedElement | null {
  const text = readComment(state, comment);

  if (!isTurnedOffComment(text)) {
    return null;
  }

  const body = turnedOffBody(text);
  const inner = EditorState.create({ doc: body, extensions: [xml()] });
  const tree = body ? ensureSyntaxTree(inner, inner.doc.length, DEFAULT_SYNTAX_TREE_TIMEOUT_MS) : null;
  const elements = tree?.topNode.getChildren(PARSER_NODE_NAMES.element) ?? [];

  if (!tree || elements.length !== 1 || !isOnlyElement(inner, tree.topNode) || hasErrorNode(tree.topNode)) {
    return null;
  }

  const found: FetchXmlDiagnostic[] = [];
  collectSyntaxErrors(inner, tree.topNode, found);

  if (found.length > 0) {
    return null;
  }

  const tagNameNode = elements[0].firstChild?.getChild(PARSER_NODE_NAMES.tagName);
  const tagName = tagNameNode ? inner.sliceDoc(tagNameNode.from, tagNameNode.to) : '';

  if (!isNodeTag(tagName) || !canBeTurnedOff(tagName)) {
    return null;
  }

  const parsed = readElement(inner, elements[0], parent, found, unknownAttributes);

  for (const diagnostic of found) {
    diagnostics.push({ ...diagnostic, from: comment.from, to: comment.to });
  }

  if (parsed) {
    parsed.disabled = true;
  }

  return parsed;
}

/** Nothing but the element: white space around it is layout, anything else would be lost. */
function isOnlyElement(state: EditorState, topNode: SyntaxNode): boolean {
  for (let child = topNode.firstChild; child; child = child.nextSibling) {
    if (child.name !== PARSER_NODE_NAMES.element && !(child.name === PARSER_NODE_NAMES.text && !state.sliceDoc(child.from, child.to).trim())) {
      return false;
    }
  }

  return true;
}

function addComment(parsed: ParsedElement, place: keyof NodeComments, comments: string[]): void {
  if (comments.length > 0) {
    parsed.comments ??= { before: [], after: [], inside: [] };
    parsed.comments[place].push(...comments);
  }
}

/**
 * Hands each comment between the elements of one parent to the element it belongs to: a comment on the same line
 * as the end of an element goes after that element, any other goes before the next element. Comments left at
 * the end are the caller's to place.
 */
class CommentPlacer {
  private waiting: string[] = [];
  private previous: { element: ParsedElement; end: number } | null = null;

  constructor(private state: EditorState) { }

  comment(node: SyntaxNode): void {
    const text = readComment(this.state, node);

    if (this.previous && this.state.doc.lineAt(this.previous.end).number === this.state.doc.lineAt(node.from).number) {
      addComment(this.previous.element, 'after', [text]);
      this.previous.end = node.to;
    } else {
      this.waiting.push(text);
    }
  }

  /** An element starts: the comments that wait go before it. A null element could not be read; its comments are dropped with it. */
  element(parsed: ParsedElement | null, node: SyntaxNode): void {
    if (parsed) {
      addComment(parsed, 'before', this.waiting);
    }

    this.waiting = [];
    this.previous = parsed && { element: parsed, end: node.to };
  }

  /** Anything between elements that is not white space or a comment cuts the link between a comment and the element before it. */
  separator(): void {
    this.previous = null;
  }

  rest(): string[] {
    return this.waiting;
  }
}

/** Comments and declarations next to the root element: the comments belong to it, the declarations are removed. */
function readTopLevel(
  state: EditorState,
  topNode: SyntaxNode,
  rootNode: SyntaxNode,
  root: ParsedElement | null,
  diagnostics: FetchXmlDiagnostic[]
): void {
  const placer = new CommentPlacer(state);

  for (let child = topNode.firstChild; child; child = child.nextSibling) {
    switch (child.name) {
      case PARSER_NODE_NAMES.comment:
        placer.comment(child);
        break;
      case PARSER_NODE_NAMES.element:
        placer.element(child.from === rootNode.from ? root : null, child);
        break;
      case PARSER_NODE_NAMES.processingInstruction:
      case PARSER_NODE_NAMES.doctype:
        diagnostics.push(removedDeclarationWarning(state, child));
        placer.separator();
        break;
    }
  }

  if (root) {
    addComment(root, 'after', placer.rest());
  }
}

/**
 * Syntax errors in text order, then the elements that are not closed, from the innermost out. A missing quote
 * is reported alone: what follows it is only what the parser made of the quote that is not there.
 */
function collectSyntaxErrors(state: EditorState, topNode: SyntaxNode, diagnostics: FetchXmlDiagnostic[]): void {
  const syntaxErrors: FetchXmlDiagnostic[] = [];
  let missingQuote: FetchXmlDiagnostic | null = null;
  const cursor = topNode.cursor();

  do {
    const node = cursor.node;

    if (node.type.isError) {
      if (!(node.from === node.to && isInsideUnclosedElement(node))) {
        syntaxErrors.push(error(node.from, node.to, 'syntax error.'));
      }
    } else if (node.name === PARSER_NODE_NAMES.mismatchedCloseTag) {
      syntaxErrors.push(error(node.from, node.to, `closing tag ${state.sliceDoc(node.from, node.to)} does not match the open tag.`));
    } else if (node.name === PARSER_NODE_NAMES.entityReference && !isPredefinedEntity(state.sliceDoc(node.from, node.to))) {
      syntaxErrors.push(error(node.from, node.to, `unknown entity ${state.sliceDoc(node.from, node.to)}.`));
    } else if (!missingQuote && (node.name === PARSER_NODE_NAMES.openTag || node.name === PARSER_NODE_NAMES.selfClosingTag)) {
      missingQuote = findMissingQuote(state, node);
    }
  } while (cursor.next());

  const reported = missingQuote
    ? [...syntaxErrors.filter(d => d.from < missingQuote.from), missingQuote]
    : [...syntaxErrors, ...collectUnclosedElements(state, topNode)];

  const seen = new Set<string>();

  for (const diagnostic of reported) {
    const key = `${diagnostic.from}:${diagnostic.to}:${diagnostic.message}`;

    if (!seen.has(key)) {
      seen.add(key);
      diagnostics.push(diagnostic);
    }
  }
}

function hasErrorNode(node: SyntaxNode): boolean {
  if (node.type.isError) {
    return true;
  }

  for (let child = node.firstChild; child; child = child.nextSibling) {
    if (hasErrorNode(child)) {
      return true;
    }
  }

  return false;
}

/** The parser does not mark the place of a lost quote: the value runs on and swallows what follows it. */
function findMissingQuote(state: EditorState, tag: SyntaxNode): FetchXmlDiagnostic | null {
  if (!hasErrorNode(tag)) {
    return null;
  }

  const tagNameNode = tag.getChild(PARSER_NODE_NAMES.tagName);

  for (const attribute of tag.getChildren(PARSER_NODE_NAMES.attribute)) {
    const nameNode = attribute.getChild(PARSER_NODE_NAMES.attributeName);
    const valueNode = attribute.getChild(PARSER_NODE_NAMES.attributeValue);

    if (tagNameNode && nameNode && valueNode
      && (hasErrorNode(valueNode) || /<[/a-zA-Z]/.test(state.sliceDoc(valueNode.from, valueNode.to)))) {
      const attributeName = state.sliceDoc(nameNode.from, nameNode.to);
      const tagName = state.sliceDoc(tagNameNode.from, tagNameNode.to);

      return error(valueNode.from, valueNode.to, `attribute ${attributeName} on <${tagName}> has a missing quote.`);
    }
  }

  return null;
}

/** An element that has an open tag and no closing tag. The parser ends it at the end of the text or where its parent closes. */
function isUnclosed(element: SyntaxNode): boolean {
  return element.firstChild?.name === PARSER_NODE_NAMES.openTag
    && element.lastChild?.name !== PARSER_NODE_NAMES.closeTag;
}

function isInsideUnclosedElement(node: SyntaxNode): boolean {
  return node.parent?.name === PARSER_NODE_NAMES.element && isUnclosed(node.parent);
}

function collectUnclosedElements(state: EditorState, node: SyntaxNode): FetchXmlDiagnostic[] {
  const found: FetchXmlDiagnostic[] = [];

  for (let child = node.firstChild; child; child = child.nextSibling) {
    found.push(...collectUnclosedElements(state, child));
  }

  if (node.name === PARSER_NODE_NAMES.element && isUnclosed(node)) {
    const openTag = node.firstChild;
    const tagNameNode = openTag?.getChild(PARSER_NODE_NAMES.tagName);

    // A broken open tag and a wrong closing tag are reported where they are
    if (openTag && tagNameNode && !hasErrorNode(openTag) && !node.getChild(PARSER_NODE_NAMES.mismatchedCloseTag)) {
      found.push(error(openTag.from, openTag.to, `<${state.sliceDoc(tagNameNode.from, tagNameNode.to)}> is not closed.`));
    }
  }

  return found;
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

/** The query is a <fetch> with one <entity>, and every other element sits only under the parents FetchXML allows. */
function checkPlacement(
  tagName: NodeTag,
  parent: Place,
  tagNameNode: SyntaxNode,
  diagnostics: FetchXmlDiagnostic[]
): void {
  let message: string | null = null;

  if (parent === 'fragment') {
    return;
  }

  if (parent === 'root') {
    message = tagName === 'fetch' ? null : `the root element must be <fetch>, not <${tagName}>.`;
  } else if (!NODE_TYPES[parent.tagName].children.includes(tagName)) {
    message = `<${tagName}> is not allowed inside <${parent.tagName}>.`;
  } else if (tagName === 'entity' && parent.children.some(child => child.tagName === 'entity')) {
    message = 'only one <entity> is allowed inside <fetch>.';
  }

  if (message) {
    diagnostics.push(error(tagNameNode.from, tagNameNode.to, message));
  }
}

function readElement(
  state: EditorState,
  element: SyntaxNode,
  parent: Place,
  diagnostics: FetchXmlDiagnostic[],
  unknownAttributes: 'error' | 'warning'
): ParsedElement | null {
  const tag = element.firstChild;
  const tagNameNode = tag?.getChild(PARSER_NODE_NAMES.tagName);

  if (!tag || !tagNameNode) {
    diagnostics.push(error(element.from, tag?.to ?? element.to, 'missing tag name.'));
    return null;
  }

  const tagName = state.sliceDoc(tagNameNode.from, tagNameNode.to);

  if (!isNodeTag(tagName)) {
    diagnostics.push(error(tagNameNode.from, tagNameNode.to, `unknown tag <${tagName}>.`));
    return null;
  }

  checkPlacement(tagName, parent, tagNameNode, diagnostics);

  const parsed: ParsedElement = {
    tagName,
    nodeName: NODE_TYPES[tagName].label,
    attributes: [],
    text: '',
    children: []
  };

  const seenAttributes = new Set<string>();

  for (const attribute of tag.getChildren(PARSER_NODE_NAMES.attribute)) {
    const nameNode = attribute.getChild(PARSER_NODE_NAMES.attributeName);
    const valueNode = attribute.getChild(PARSER_NODE_NAMES.attributeValue);

    if (!nameNode || !valueNode) {
      diagnostics.push(error(attribute.from, attribute.to, 'attribute without a value.'));
      continue;
    }

    // Names are case-sensitive, as in XML
    const name = state.sliceDoc(nameNode.from, nameNode.to);

    if (seenAttributes.has(name)) {
      diagnostics.push(error(nameNode.from, nameNode.to, `duplicate attribute ${name} on <${tagName}>.`));
      continue;
    }

    seenAttributes.add(name);

    // The element text of a value is stored under an attribute name of its own: written as an XML attribute
    // it would replace the text, so it is never accepted, not even as an unknown attribute
    if (findAttributeType(tagName, name)?.text) {
      diagnostics.push(error(nameNode.from, nameNode.to, `attribute ${name} on <${tagName}> is not allowed: write the text inside the element.`));
      continue;
    }

    if (!isAllowedXmlAttribute(tagName, name)) {
      diagnostics.push({
        from: nameNode.from,
        to: nameNode.to,
        message: `unknown attribute ${name} on <${tagName}>.`,
        severity: unknownAttributes
      });
    }

    const rawValue = removeQuotes(state.sliceDoc(valueNode.from, valueNode.to));

    for (const reference of findInvalidCharacterReferences(rawValue)) {
      diagnostics.push(error(valueNode.from, valueNode.to, `invalid character reference ${reference}.`));
    }

    parsed.attributes.push({ name, value: decodeXmlEntities(rawValue) });
  }

  const { pieces, rest } = readContent(state, tag.nextSibling, parsed, parsed.children, run => {
    if (!holdsElementText(tagName)) {
      diagnostics.push(ignoredTextWarning(tagName, run));
    }
  }, diagnostics, unknownAttributes);
  addComment(parsed, 'inside', rest);

  // Only an element that holds text keeps it; for any other the text was reported above
  parsed.text = trimFormatting(pieces);

  return parsed;
}

/**
 * What stands between the tags of an element: its child elements go into `children`, each run of text between them
 * to `onText`. Returns every piece of text, and the comments that no child element took.
 */
function readContent(
  state: EditorState,
  first: SyntaxNode | null,
  parent: Place,
  children: ParsedElement[],
  onText: (run: TextRun) => void,
  diagnostics: FetchXmlDiagnostic[],
  unknownAttributes: 'error' | 'warning'
): { pieces: TextPiece[], rest: string[] } {
  const pieces: TextPiece[] = [];
  const comments = new CommentPlacer(state);
  let run: TextRun | null = null;

  const endRun = () => {
    if (run) {
      onText(run);
    }
    run = null;
  };

  for (let child = first; child; child = child.nextSibling) {
    let piece: string | null = null;
    let isPlainText = false;

    switch (child.name) {
      case PARSER_NODE_NAMES.element: {
        endRun();
        const parsedChild = readElement(state, child, parent, diagnostics, unknownAttributes);
        if (parsedChild) {
          children.push(parsedChild);
        }
        comments.element(parsedChild, child);
        break;
      }
      case PARSER_NODE_NAMES.comment: {
        const turnedOff = readTurnedOff(state, child, parent, diagnostics, unknownAttributes);

        if (turnedOff) {
          endRun();
          children.push(turnedOff);
          comments.element(turnedOff, child);
        } else {
          comments.comment(child);
        }
        break;
      }
      case PARSER_NODE_NAMES.processingInstruction:
      case PARSER_NODE_NAMES.doctype:
        diagnostics.push(removedDeclarationWarning(state, child));
        comments.separator();
        break;
      case PARSER_NODE_NAMES.text:
        piece = state.sliceDoc(child.from, child.to);
        isPlainText = true;
        break;
      case PARSER_NODE_NAMES.entityReference:
      case PARSER_NODE_NAMES.characterReference:
        for (const reference of findInvalidCharacterReferences(state.sliceDoc(child.from, child.to))) {
          diagnostics.push(error(child.from, child.to, `invalid character reference ${reference}.`));
        }
        piece = decodeXmlEntities(state.sliceDoc(child.from, child.to));
        break;
      case PARSER_NODE_NAMES.cdata:
        piece = state.sliceDoc(child.from, child.to).replace(/^<!\[CDATA\[/, '').replace(/\]\]>$/, '');
        break;
    }

    if (piece !== null) {
      if (!(isPlainText && !piece.trim())) {
        comments.separator();
      }

      pieces.push({ text: piece, isPlainText });
      run = extendRun(state, run, child, piece);
    }
  }

  endRun();

  return { pieces, rest: comments.rest() };
}

/** A piece of an element's text. Only plain text can be formatting: a character from a reference or a CDATA section is data. */
interface TextPiece {
  text: string;
  isPlainText: boolean;
}

const LINE_BREAK = /[\r\n]/;

/** The XML white space (space, tab, CR, LF) at the start of the pieces, or at their end. Not `\s`: that would take a no-break space, which is data. */
function edgeWhitespace(pieces: TextPiece[], atEnd: boolean): string {
  const ordered = atEnd ? [...pieces].reverse() : pieces;
  const pattern = atEnd ? /[ \t\r\n]*$/ : /^[ \t\r\n]*/;
  let whitespace = '';

  for (const { text, isPlainText } of ordered) {
    if (!isPlainText) {
      break;
    }

    const edge = pattern.exec(text)![0];
    whitespace = atEnd ? edge + whitespace : whitespace + edge;

    if (edge.length < text.length) {
      break;
    }
  }

  return whitespace;
}

/**
 * The text of an element without its indentation. Each edge is cut when its white space holds a line break,
 * because that white space is the layout of the XML. White space without a line break was typed on purpose and stays.
 */
function trimFormatting(pieces: TextPiece[]): string {
  const text = pieces.map(piece => piece.text).join('');
  const leading = edgeWhitespace(pieces, false);

  if (leading.length === text.length) {
    return LINE_BREAK.test(leading) ? '' : text;
  }

  const trailing = edgeWhitespace(pieces, true);
  const start = LINE_BREAK.test(leading) ? leading.length : 0;
  const end = LINE_BREAK.test(trailing) ? text.length - trailing.length : text.length;

  return text.slice(start, end);
}

/** The text between two child elements, from its first to its last visible character. */
export interface TextRun {
  from: number;
  to: number;
  text: string;
}

/** Adds a piece of text to the run. A piece that is only white space is not visible, so it does not start the run or move its ends. */
function extendRun(state: EditorState, run: TextRun | null, node: SyntaxNode, piece: string): TextRun | null {
  if (!piece.trim()) {
    return run && { ...run, text: run.text + piece };
  }

  const raw = state.sliceDoc(node.from, node.to);
  const from = node.from + raw.length - raw.trimStart().length;
  const to = node.to - (raw.length - raw.trimEnd().length);

  return { from: run?.from ?? from, to, text: (run?.text ?? '') + piece };
}

function shortPreview(text: string): string {
  const preview = text.replace(/\s+/g, ' ').trim();
  return preview.length > IGNORED_TEXT_PREVIEW_LENGTH ? `${preview.slice(0, IGNORED_TEXT_PREVIEW_LENGTH).trimEnd()}...` : preview;
}

/** Parse keeps comments only: an XML declaration, a document type or a processing instruction would be lost without a word. */
function removedDeclarationWarning(state: EditorState, node: SyntaxNode): FetchXmlDiagnostic {
  const text = state.sliceDoc(node.from, node.to);
  const kind = node.name === PARSER_NODE_NAMES.doctype ? 'document type declaration'
    : /^<\?xml(\s|\?)/.test(text) ? 'XML declaration' : 'processing instruction';

  return {
    from: node.from,
    to: node.to,
    message: `The ${kind} "${shortPreview(text)}" is removed: only comments are kept.`,
    severity: 'warning',
    ignoredText: true
  };
}

export function ignoredTextWarning(tagName: NodeTag, run: TextRun): FetchXmlDiagnostic {
  const shown = shortPreview(run.text);
  const holders = NODE_TAGS.filter(holdsElementText).map(tag => `<${tag}>`).join(' or ');

  return {
    from: run.from,
    to: run.to,
    message: `"${shown}" inside <${tagName}> is ignored: only ${holders} can hold text.`,
    severity: 'warning',
    ignoredText: true
  };
}

function removeQuotes(str: string): string {
  if (str.length >= 2 && (str[0] === '"' || str[0] === '\'') && str[str.length - 1] === str[0]) {
    return str.slice(1, -1);
  }
  return str;
}
