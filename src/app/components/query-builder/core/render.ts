/**
 * The tree as FetchXML text, with the place of every node in it.
 * Two-space indent; a node without children is self-closing (` />`); a value node with a text
 * attribute renders as `<value>text</value>`; attributes with an empty value are omitted.
 * Comments come back where they were: before an element on their own lines, after it on its last line,
 * inside it after its last child. A node with comments inside is never self-closing.
 * A node that is turned off is written as a comment in its own place, see writeTurnedOff.
 */
import { findAttributeType, holdsElementText } from '../models/node-types';
import type { NodeSpan, TextRange } from '../models/rendered-xml';
import { escapeXmlAttribute, escapeXmlText } from '../models/xml-escape';
import { OFF_MARKER, escapeCommentText } from '../services/xml-parsing-services/turned-off-comment';
import { ModelNode } from './model-node';

export interface RenderedTree {
  readonly text: string;
  /** By node id. A node inside a turned-off node has the place of that comment, because that is where it is in the text. */
  readonly spans: ReadonlyMap<string, NodeSpan>;
}

/** The lines a node takes, counted from 0: the whole block, and the lines that get the fill. */
interface LineSpan {
  block: [number, number];
  tags: [number, number][];
}

/** How attribute values and element text are written. */
export interface XmlStyle {
  readonly quote: '"' | "'";
  readonly attribute: (value: string) => string;
  readonly text: (value: string) => string;
}

const EDITOR_STYLE: XmlStyle = { quote: '"', attribute: escapeXmlAttribute, text: escapeValueText };

interface Context {
  style: XmlStyle;
  /** How many levels deeper than the tree the lines go, inside turned-off nodes. */
  shift: number;
  /** The turned-off node whose own element is being written. */
  bodyRoot: ModelNode | null;
  lines: string[];
  /** Absent inside a turned-off node: what is written there has no place of its own. */
  spans?: Map<string, LineSpan>;
}

export function render(root: ModelNode, style = EDITOR_STYLE): RenderedTree {
  const lines: string[] = [];
  const lineSpans = new Map<string, LineSpan>();
  write(root, 0, { style, shift: 0, bodyRoot: null, lines, spans: lineSpans });

  const starts: number[] = [];
  const ends: number[] = [];
  let length = 0;
  for (const line of lines) {
    starts.push(length);
    length += line.replace(/\r\n?/g, '\n').length;
    ends.push(length);
    length += 1;
  }

  const range = ([first, last]: [number, number]): TextRange => ({ from: starts[first], to: ends[last] });
  const spans = new Map<string, NodeSpan>();
  lineSpans.forEach((span, id) => spans.set(id, { block: range(span.block), tags: span.tags.map(range) }));

  return { text: lines.join('\n'), spans };
}

function write(node: ModelNode, level: number, context: Context): void {
  const { lines, spans, bodyRoot } = context;

  if (node.disabled && node !== bodyRoot) {
    writeTurnedOff(node, level, context);
    return;
  }

  const indent = indentOf(level + context.shift);
  const attributes = attributeText(node, context.style);
  const openTag = attributes ? `${indent}<${node.tag} ${attributes}` : `${indent}<${node.tag}`;
  const textAttribute = holdsElementText(node.tag)
    ? node.attributes.find(attribute => findAttributeType(node.tag, attribute.name)?.text)
    : undefined;
  const inside = node.comments?.inside ?? [];

  if (node !== bodyRoot) {
    for (const comment of node.comments?.before ?? []) lines.push(commentOf(comment, indent));
  }

  if (textAttribute || (holdsElementText(node.tag) && inside.length > 0)) {
    const text = textAttribute?.value ? context.style.text(textAttribute.value) : '';
    spans?.set(node.id, singleLine(lines.length));
    writeEnd(node, level, `${openTag}>${text}${inside.map(comment => commentOf(comment)).join('')}</${node.tag}>`, context);
  } else if (node.children.length > 0 || inside.length > 0) {
    const openLine = lines.length;
    lines.push(`${openTag}>`);
    for (const child of node.children) write(child, level + 1, context);

    const closeLine = lines.length + inside.length;
    for (const comment of inside) lines.push(commentOf(comment, indentOf(level + context.shift + 1)));
    writeEnd(node, level, `${indent}</${node.tag}>`, context);
    spans?.set(node.id, { block: [openLine, closeLine], tags: [[openLine, openLine], [closeLine, closeLine]] });
  } else {
    spans?.set(node.id, singleLine(lines.length));
    writeEnd(node, level, `${openTag} />`, context);
  }
}

/**
 * The last line of an element with the comments after it. They stay on that line, except after the root:
 * Parse cannot tell which of them were on the line of the closing tag, so each gets a line of its own.
 */
function writeEnd(node: ModelNode, level: number, line: string, context: Context): void {
  const after = node === context.bodyRoot ? [] : node.comments?.after ?? [];

  if (level === 0) context.lines.push(line, ...after.map(comment => commentOf(comment)));
  else context.lines.push(withCommentsAfter(line, after));
}

/**
 * A turned-off node and its subtree, as one comment where the node stands: on the line of the marker when the
 * element fits there, between the marker and the end otherwise. The comments of the node itself stay outside.
 * `--` is not allowed in a comment, so it is written as a reference inside (see escapeCommentText). A turned-off
 * node inside is written the same way, and the escaping nests.
 */
function writeTurnedOff(node: ModelNode, level: number, context: Context): void {
  const { lines, spans } = context;
  const indent = indentOf(level + context.shift);
  const body: string[] = [];
  write(node, level, { style: context.style, shift: context.shift + 1, bodyRoot: node, lines: body });

  for (const comment of node.comments?.before ?? []) lines.push(commentOf(comment, indent));

  const first = lines.length;
  const marker = `${indent}<!--${OFF_MARKER}`;
  if (body.length === 1) lines.push(`${marker} ${escapeCommentText(body[0].trim())} -->`);
  else lines.push(marker, ...body.map(escapeCommentText), `${indent}-->`);

  lines[lines.length - 1] = withCommentsAfter(lines[lines.length - 1], node.comments?.after ?? []);

  if (spans) {
    const place: LineSpan = { block: [first, lines.length - 1], tags: [[first, lines.length - 1]] };
    const mark = (inside: ModelNode) => {
      spans.set(inside.id, place);
      inside.children.forEach(mark);
    };
    mark(node);
  }
}

/** The element text is not written here, and empty values are left out. */
function attributeText(node: ModelNode, { quote, attribute }: XmlStyle): string {
  const written: string[] = [];

  for (const { name, value } of node.attributes) {
    const type = findAttributeType(node.tag, name);
    if (type?.text || type?.render === false || !value) continue;
    if (type?.ignoreFalse && (value === 'false' || value === '0')) continue;
    written.push(`${name}=${quote}${attribute(value)}${quote}`);
  }

  return written.join(' ');
}

/** A line break is written as a reference: Parse removes the line breaks at the edges of the text as formatting. */
function escapeValueText(text: string): string {
  return escapeXmlText(text).replace(/\r/g, '&#13;').replace(/\n/g, '&#10;');
}

function withCommentsAfter(line: string, comments: readonly string[]): string {
  return comments.reduce((whole, comment) => `${whole} ${commentOf(comment)}`, line);
}

/** The lines of a comment are written as they are: only the first one gets the indent. */
function commentOf(text: string, indent = ''): string {
  return `${indent}<!--${text}-->`;
}

function singleLine(line: number): LineSpan {
  return { block: [line, line], tags: [[line, line]] };
}

function indentOf(level: number): string {
  return '  '.repeat(level);
}
