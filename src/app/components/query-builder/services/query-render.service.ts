import { Injectable, OnDestroy } from '@angular/core';
import { Subject, debounceTime, takeUntil } from 'rxjs';
import { NodeTreeService } from './node-tree.service';
import { QueryNode } from '../models/query-node';
import { ValueAttributeData } from '../models/constants/attribute-data';
import { escapeXmlText } from '../models/attribute-display-values';
import { OFF_MARKER, escapeCommentText } from './xml-parsing-services/turned-off-comment';
import { NodeSpan, RenderedXml, TextRange } from '../models/rendered-xml';

/**
 * Renders the node tree as FetchXML text. Pure: reads the current attribute values, no subscriptions.
 * Two-space indent; a node without children is self-closing (` />`); a value node with a text
 * attribute renders as `<value>text</value>`; attributes with an empty value are omitted.
 * Comments come back where they were: before an element on their own lines, after it on its last line,
 * inside it after its last child. A node with comments inside is never self-closing.
 * A node that is turned off is written as a comment in its own place, see renderTurnedOff.
 */
export function renderFetchXml(root: QueryNode): string {
  return renderFetchXmlWithSpans(root).text;
}

/** The lines a node takes in the rendered text, counted from 0: the whole block, and the lines that get the fill. */
interface LineSpan {
  block: [number, number];
  tags: [number, number][];
}

/**
 * The same text, with the place of every node in it (see NodeSpan). A node inside a turned-off node has the place of
 * that comment, because that is where it is in the text.
 */
export function renderFetchXmlWithSpans(root: QueryNode): RenderedXml {
  const lineSpans = new Map<QueryNode, LineSpan>();
  const lines = renderNodes(listFrom(root), { shift: 0, bodyRoot: null }, lineSpans);

  const starts: number[] = [];
  let length = 0;
  for (const line of lines) {
    starts.push(length);
    length += line.replace(/\r\n?/g, '\n').length + 1;
  }
  const range = ([first, last]: [number, number]): TextRange => ({
    from: starts[first],
    to: starts[last] + lines[last].replace(/\r\n?/g, '\n').length
  });

  const spans = new Map<QueryNode, NodeSpan>();
  lineSpans.forEach((span, node) => spans.set(node, { block: range(span.block), tags: span.tags.map(range) }));

  return { text: lines.join('\n'), spans };
}

/** `shift`: how many levels deeper than the tree the lines go, inside turned-off nodes. `bodyRoot`: the turned-off node whose own element is being written. */
interface RenderContext {
  shift: number;
  bodyRoot: QueryNode | null;
}

function listFrom(first: QueryNode): QueryNode[] {
  const nodes: QueryNode[] = [];

  for (let node: QueryNode | null | undefined = first; node; node = node.next) {
    nodes.push(node);
  }

  return nodes;
}

/** `spans` is given for the lines of the document itself; what is written inside a turned-off node has no place of its own. */
function renderNodes(nodes: QueryNode[], context: RenderContext, spans?: Map<QueryNode, LineSpan>): string[] {
  const lines: string[] = [];
  const openNodes: { node: QueryNode; openLine: number }[] = [];

  const closeLast = () => {
    const { node, openLine } = openNodes.pop()!;
    const closeLine = lines.length + (node.comments?.inside ?? []).length;
    lines.push(...renderClosing(node, context));
    spans?.set(node, { block: [openLine, closeLine], tags: [[openLine, openLine], [closeLine, closeLine]] });
  };

  for (let index = 0; index < nodes.length; index++) {
    const node = nodes[index];

    while (openNodes.length > 0 && openNodes[openNodes.length - 1].node.level >= node.level) {
      closeLast();
    }

    if (node.disabled && node !== context.bodyRoot) {
      let end = index + 1;
      while (end < nodes.length && nodes[end].level > node.level) {
        end++;
      }

      const subtree = nodes.slice(index, end);
      const before = (node.comments?.before ?? []).length;
      const first = lines.length + before;
      lines.push(...renderTurnedOff(subtree, context));
      const place: LineSpan = { block: [first, lines.length - 1], tags: [[first, lines.length - 1]] };
      subtree.forEach(inside => spans?.set(inside, place));
      index = end - 1;
      continue;
    }

    const indent = getIndent(node.level + context.shift);
    const attributes = renderAttributes(node);
    const openTag = attributes ? `${indent}<${node.tagName} ${attributes}` : `${indent}<${node.tagName}`;
    const textAttribute = node.tagName === 'value'
      ? node.attributes$.value.find(attr => attr.editorName === ValueAttributeData.InnerText.EditorName)
      : undefined;
    const hasChildren = index + 1 < nodes.length && nodes[index + 1].level > node.level;
    const inside = node.comments?.inside ?? [];

    if (node !== context.bodyRoot) {
      lines.push(...(node.comments?.before ?? []).map(comment => renderComment(comment, indent)));
    }

    if (textAttribute || (node.tagName === 'value' && inside.length > 0)) {
      const text = textAttribute?.value$.value ? escapeValueText(textAttribute.value$.value) : '';
      spans?.set(node, singleLine(lines.length));
      lines.push(...renderEnd(node, `${openTag}>${text}${inside.map(comment => renderComment(comment)).join('')}</${node.tagName}>`, context));
    } else if (hasChildren || inside.length > 0) {
      openNodes.push({ node, openLine: lines.length });
      lines.push(`${openTag}>`);
    } else {
      spans?.set(node, singleLine(lines.length));
      lines.push(...renderEnd(node, `${openTag} />`, context));
    }
  }

  while (openNodes.length > 0) {
    closeLast();
  }

  return lines;
}

function singleLine(line: number): LineSpan {
  return { block: [line, line], tags: [[line, line]] };
}

/**
 * A turned-off node and its subtree, as one comment where the node stands. Its element is written as usual inside
 * the comment: on the line of the marker when it fits there, between the marker and the end otherwise.
 * `--` is not allowed in a comment, so it is written as a reference inside (see escapeCommentText); a turned-off node
 * inside is written the same way, and the escaping nests. The comments of the node itself stay outside.
 */
function renderTurnedOff(subtree: QueryNode[], context: RenderContext): string[] {
  const node = subtree[0];
  const indent = getIndent(node.level + context.shift);
  const body = renderNodes(subtree, { shift: context.shift + 1, bodyRoot: node });
  const marker = `${indent}<!--${OFF_MARKER}`;
  const lines = [
    ...(node.comments?.before ?? []).map(comment => renderComment(comment, indent)),
    ...(body.length === 1 ? [`${marker} ${escapeCommentText(body[0].trim())} -->`] : [marker, ...body.map(escapeCommentText), `${indent}-->`])
  ];

  const after = node.comments?.after ?? [];
  lines[lines.length - 1] = after.reduce((text, comment) => `${text} ${renderComment(comment)}`, lines[lines.length - 1]);

  return lines;
}

/** The lines of a comment are written as they are: only the first one gets the indent. */
function renderComment(text: string, indent = ''): string {
  return `${indent}<!--${text}-->`;
}

/**
 * The last line of an element with the comments after it. They stay on that line, except after the root:
 * Parse cannot tell which of them were on the line of the closing tag, so each gets a line of its own.
 */
function renderEnd(node: QueryNode, line: string, context: RenderContext): string[] {
  const after = node === context.bodyRoot ? [] : node.comments?.after ?? [];

  return node.level === 0
    ? [line, ...after.map(comment => renderComment(comment))]
    : [after.reduce((text, comment) => `${text} ${renderComment(comment)}`, line)];
}

/** A line break is written as a reference: Parse removes the line breaks at the edges of the text as formatting. */
function escapeValueText(text: string): string {
  return escapeXmlText(text).replace(/\r/g, '&#13;').replace(/\n/g, '&#10;');
}

function renderAttributes(node: QueryNode): string {
  return node.attributes$.value
    // The inner text of a value node is rendered as element text, not as an attribute; some attributes are never rendered
    .filter(attr => attr.render && !(node.tagName === 'value' && attr.editorName === ValueAttributeData.InnerText.EditorName))
    .map(attr => attr.attributeDisplayValues.getEditorViewDisplayValueFor(attr.value$.value))
    .filter(value => value !== '')
    .join(' ');
}

function renderClosing(node: QueryNode, context: RenderContext): string[] {
  const indent = getIndent(node.level + context.shift);
  const inside = (node.comments?.inside ?? []).map(comment => renderComment(comment, getIndent(node.level + context.shift + 1)));

  return [...inside, ...renderEnd(node, `${indent}</${node.tagName}>`, context)];
}

function getIndent(level: number): string {
  return '  '.repeat(level);
}

@Injectable({ providedIn: 'root' })
export class QueryRenderService implements OnDestroy {
  private destroy$ = new Subject<void>();

  constructor(private nodeTreeService: NodeTreeService) {
    // One subscription for the lifetime of the service: re-render after any change of the tree,
    // smoothed so that a burst of changes (e.g. a form filling several attributes) renders once.
    this.nodeTreeService.treeChanged$.pipe(
      debounceTime(30),
      takeUntil(this.destroy$)
    ).subscribe(() => this.renderIfChanged());
  }

  /**
   * Renders the current tree, publishes it to xmlRequest$ (always, so the editor is refreshed) and returns the text.
   * The places of the nodes follow in renderedXml$, after the text.
   */
  renderXmlRequest(): string {
    const rendered = this.renderCurrentTree();
    this.nodeTreeService.xmlRequest$.next(rendered.text);
    this.nodeTreeService.renderedXml$.next(rendered);
    return rendered.text;
  }

  private renderIfChanged(): void {
    const rendered = this.renderCurrentTree();

    if (rendered.text !== this.nodeTreeService.xmlRequest$.value) {
      this.nodeTreeService.xmlRequest$.next(rendered.text);
    }
    this.nodeTreeService.renderedXml$.next(rendered);
  }

  private renderCurrentTree(): RenderedXml {
    const root = this.nodeTreeService.getNodeTree().value?.root;
    return root ? renderFetchXmlWithSpans(root) : { text: '', spans: new Map() };
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }
}
