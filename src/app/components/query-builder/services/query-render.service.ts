import { Injectable, OnDestroy } from '@angular/core';
import { Subject, debounceTime, takeUntil } from 'rxjs';
import { NodeTreeService } from './node-tree.service';
import { QueryNode } from '../models/query-node';
import { ValueAttributeData } from '../models/constants/attribute-data';
import { escapeXmlText } from '../models/attribute-display-values';
import { OFF_MARKER, escapeCommentText } from './xml-parsing-services/turned-off-comment';

/**
 * Renders the node tree as FetchXML text. Pure: reads the current attribute values, no subscriptions.
 * Two-space indent; a node without children is self-closing (` />`); a value node with a text
 * attribute renders as `<value>text</value>`; attributes with an empty value are omitted.
 * Comments come back where they were: before an element on their own lines, after it on its last line,
 * inside it after its last child. A node with comments inside is never self-closing.
 * A node that is turned off is written as a comment in its own place, see renderTurnedOff.
 */
export function renderFetchXml(root: QueryNode): string {
  return renderNodes(listFrom(root), { shift: 0, bodyRoot: null }).join('\n');
}

/** `shift`: how many levels deeper than the tree the lines go, inside turned-off nodes. `bodyRoot`: the turned-off node whose own element is being written. */
interface RenderContext {
  shift: number;
  bodyRoot: QueryNode | null;
}

function listFrom(first: QueryNode): QueryNode[] {
  const nodes: QueryNode[] = [];

  for (let node = first; node; node = node.next) {
    nodes.push(node);
  }

  return nodes;
}

function renderNodes(nodes: QueryNode[], context: RenderContext): string[] {
  const lines: string[] = [];
  const openNodes: QueryNode[] = [];

  for (let index = 0; index < nodes.length; index++) {
    const node = nodes[index];

    while (openNodes.length > 0 && openNodes[openNodes.length - 1].level >= node.level) {
      lines.push(...renderClosing(openNodes.pop(), context));
    }

    if (node.disabled && node !== context.bodyRoot) {
      let end = index + 1;
      while (end < nodes.length && nodes[end].level > node.level) {
        end++;
      }

      lines.push(...renderTurnedOff(nodes.slice(index, end), context));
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
      lines.push(...renderEnd(node, `${openTag}>${text}${inside.map(comment => renderComment(comment)).join('')}</${node.tagName}>`, context));
    } else if (hasChildren || inside.length > 0) {
      lines.push(`${openTag}>`);
      openNodes.push(node);
    } else {
      lines.push(...renderEnd(node, `${openTag} />`, context));
    }
  }

  while (openNodes.length > 0) {
    lines.push(...renderClosing(openNodes.pop(), context));
  }

  return lines;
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

  /** Renders the current tree, publishes it to xmlRequest$ (always, so the editor is refreshed) and returns it. */
  renderXmlRequest(): string {
    const xml = this.renderCurrentTree();
    this.nodeTreeService.xmlRequest$.next(xml);
    return xml;
  }

  private renderIfChanged(): void {
    const xml = this.renderCurrentTree();

    if (xml !== this.nodeTreeService.xmlRequest$.value) {
      this.nodeTreeService.xmlRequest$.next(xml);
    }
  }

  private renderCurrentTree(): string {
    const root = this.nodeTreeService.getNodeTree().value?.root;
    return root ? renderFetchXml(root) : '';
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }
}
