// PER-236 prototype. query-render.service.ts over the plain tree, spans by node id.
import { escapeXmlAttribute, escapeXmlText } from '../models/attribute-display-values';
import { findAttributeType } from '../models/node-types';
import { NodeSpan, TextRange } from '../models/rendered-xml';
import { OFF_MARKER, escapeCommentText } from '../services/xml-parsing-services/turned-off-comment';
import { ModelNode } from './tree';

export interface Rendered {
  text: string;
  spans: Map<string, NodeSpan>;
}

interface LineSpan {
  block: [number, number];
  tags: [number, number][];
}

export function render(root: ModelNode): Rendered {
  const lineSpans = new Map<string, LineSpan>();
  const lines: string[] = [];
  write(root, 0, null, lines, lineSpans);

  const starts: number[] = [];
  let length = 0;
  for (const line of lines) {
    starts.push(length);
    length += normalized(line).length + 1;
  }
  const range = ([first, last]: [number, number]): TextRange => ({ from: starts[first], to: starts[last] + normalized(lines[last]).length });
  const spans = new Map<string, NodeSpan>();
  lineSpans.forEach((span, id) => spans.set(id, { block: range(span.block), tags: span.tags.map(range) }));

  return { text: lines.join('\n'), spans };
}

const normalized = (line: string) => line.replace(/\r\n?/g, '\n');

/** `bodyRoot`: the turned-off node whose own element is being written. */
function write(node: ModelNode, level: number, bodyRoot: ModelNode | null, lines: string[], spans?: Map<string, LineSpan>, shift = 0): void {
  if (node.disabled && node !== bodyRoot) {
    const first = lines.length + (node.comments?.before.length ?? 0);
    lines.push(...turnedOff(node, level, shift));
    const place: LineSpan = { block: [first, lines.length - 1], tags: [[first, lines.length - 1]] };
    const mark = (inside: ModelNode) => {
      spans?.set(inside.id, place);
      inside.children.forEach(mark);
    };
    mark(node);
    return;
  }

  const indent = '  '.repeat(level + shift);
  const attributes = attributeText(node);
  const openTag = attributes ? `${indent}<${node.tag} ${attributes}` : `${indent}<${node.tag}`;
  const textAttribute = node.tag === 'value' ? node.attributes.find(attribute => attribute.name === 'valuenodeinnertext') : undefined;
  const inside = node.comments?.inside ?? [];
  const end = (line: string) => {
    const after = node === bodyRoot ? [] : node.comments?.after ?? [];
    if (level === 0) lines.push(line, ...after.map(comment => `<!--${comment}-->`));
    else lines.push(after.reduce((whole, comment) => `${whole} <!--${comment}-->`, line));
  };

  if (node !== bodyRoot) {
    for (const comment of node.comments?.before ?? []) lines.push(`${indent}<!--${comment}-->`);
  }

  if (textAttribute || (node.tag === 'value' && inside.length > 0)) {
    const value = textAttribute?.value ? escapeXmlText(textAttribute.value).replace(/\r/g, '&#13;').replace(/\n/g, '&#10;') : '';
    spans?.set(node.id, singleLine(lines.length));
    end(`${openTag}>${value}${inside.map(comment => `<!--${comment}-->`).join('')}</${node.tag}>`);
  } else if (node.children.length > 0 || inside.length > 0) {
    const openLine = lines.length;
    lines.push(`${openTag}>`);
    for (const child of node.children) write(child, level + 1, bodyRoot, lines, spans, shift);
    const closeLine = lines.length + inside.length;
    for (const comment of inside) lines.push(`${indent}  <!--${comment}-->`);
    end(`${indent}</${node.tag}>`);
    spans?.set(node.id, { block: [openLine, closeLine], tags: [[openLine, openLine], [closeLine, closeLine]] });
  } else {
    spans?.set(node.id, singleLine(lines.length));
    end(`${openTag} />`);
  }
}

const singleLine = (line: number): LineSpan => ({ block: [line, line], tags: [[line, line]] });

function turnedOff(node: ModelNode, level: number, shift: number): string[] {
  const indent = '  '.repeat(level + shift);
  const body: string[] = [];
  write(node, level, node, body, undefined, shift + 1);
  const marker = `${indent}<!--${OFF_MARKER}`;
  const lines = [
    ...(node.comments?.before ?? []).map(comment => `${indent}<!--${comment}-->`),
    ...(body.length === 1 ? [`${marker} ${escapeCommentText(body[0].trim())} -->`] : [marker, ...body.map(escapeCommentText), `${indent}-->`])
  ];
  lines[lines.length - 1] = (node.comments?.after ?? []).reduce((whole, comment) => `${whole} <!--${comment}-->`, lines[lines.length - 1]);
  return lines;
}

function attributeText(node: ModelNode): string {
  let result = '';
  for (const { name, value } of node.attributes) {
    const type = findAttributeType(node.tag, name);
    if (type?.render === false || (node.tag === 'value' && name === 'valuenodeinnertext') || !value) continue;
    if (type?.ignoreFalse && (value === 'false' || value === '0')) continue;
    result += `${result ? ' ' : ''}${name}="${escapeXmlAttribute(value)}"`;
  }
  return result;
}
