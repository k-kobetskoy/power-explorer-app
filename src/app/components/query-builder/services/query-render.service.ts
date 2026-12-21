import { Injectable, OnDestroy } from '@angular/core';
import { Subject, debounceTime, takeUntil } from 'rxjs';
import { NodeTreeService } from './node-tree.service';
import { QueryNode } from '../models/query-node';
import { ValueAttributeData } from '../models/constants/attribute-data';
import { escapeXmlText } from '../models/attribute-display-values';
import { NodeSpan, RenderedXml, TextRange } from '../models/rendered-xml';

/**
 * Renders the node tree as FetchXML text. Pure: reads the current attribute values, no subscriptions.
 * Two-space indent; a node without children is self-closing (` />`); a value node with a text
 * attribute renders as `<value>text</value>`; attributes with an empty value are omitted.
 * Comments come back where they were: before an element on their own lines, after it on its last line,
 * inside it after its last child. A node with comments inside is never self-closing.
 */
export function renderFetchXml(root: QueryNode): string {
  return renderFetchXmlWithSpans(root).text;
}

/** The same text, with the place of every node in it (see NodeSpan). */
export function renderFetchXmlWithSpans(root: QueryNode): RenderedXml {
  const writer = new LineWriter();
  const spans = new Map<QueryNode, NodeSpan>();
  const openElements: { node: QueryNode; openTag: TextRange }[] = [];

  const closeLast = () => {
    const { node, openTag } = openElements.pop();
    const closeTag = renderClosing(writer, node);
    spans.set(node, { block: { from: openTag.from, to: closeTag.to }, tags: [openTag, closeTag] });
  };

  for (let node = root; node; node = node.next) {
    while (openElements.length > 0 && openElements[openElements.length - 1].node.level >= node.level) {
      closeLast();
    }

    const indent = getIndent(node.level);
    const attributes = renderAttributes(node);
    const openTag = attributes ? `${indent}<${node.tagName} ${attributes}` : `${indent}<${node.tagName}`;
    const textAttribute = node.tagName === 'value'
      ? node.attributes$.value.find(attr => attr.editorName === ValueAttributeData.InnerText.EditorName)
      : undefined;
    const hasChildren = !!node.next && node.next.level > node.level;
    const inside = node.comments?.inside ?? [];

    (node.comments?.before ?? []).forEach(comment => writer.add(renderComment(comment, indent)));

    if (textAttribute || (node.tagName === 'value' && inside.length > 0)) {
      const text = textAttribute?.value$.value ? escapeValueText(textAttribute.value$.value) : '';
      spans.set(node, singleLineSpan(renderEnd(writer, node, `${openTag}>${text}${inside.map(comment => renderComment(comment)).join('')}</${node.tagName}>`)));
    } else if (hasChildren || inside.length > 0) {
      openElements.push({ node, openTag: writer.add(`${openTag}>`) });
    } else {
      spans.set(node, singleLineSpan(renderEnd(writer, node, `${openTag} />`)));
    }
  }

  while (openElements.length > 0) {
    closeLast();
  }

  return { text: writer.text, spans };
}

function singleLineSpan(range: TextRange): NodeSpan {
  return { block: range, tags: [range] };
}

/** Collects the lines of the text and knows where each of them sits, in the form the editor shows the text. */
class LineWriter {
  private readonly lines: string[] = [];
  private length = 0;

  get text(): string {
    return this.lines.join('\n');
  }

  /** The line may hold line breaks of a comment: they are counted too. */
  add(line: string): TextRange {
    const from = this.length;
    const to = from + line.replace(/\r\n?/g, '\n').length;
    this.lines.push(line);
    this.length = to + 1;
    return { from, to };
  }
}

/** The lines of a comment are written as they are: only the first one gets the indent. */
function renderComment(text: string, indent = ''): string {
  return `${indent}<!--${text}-->`;
}

/**
 * Writes the last line of an element with the comments after it. They stay on that line, except after the root:
 * Parse cannot tell which of them were on the line of the closing tag, so each gets a line of its own.
 * Returns the range of the line of the element.
 */
function renderEnd(writer: LineWriter, node: QueryNode, line: string): TextRange {
  const after = node.comments?.after ?? [];

  if (node.level === 0) {
    const range = writer.add(line);
    after.forEach(comment => writer.add(renderComment(comment)));
    return range;
  }

  return writer.add(after.reduce((text, comment) => `${text} ${renderComment(comment)}`, line));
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

/** Writes the comments inside the element and its closing tag; returns the range of the line of the closing tag. */
function renderClosing(writer: LineWriter, node: QueryNode): TextRange {
  const indent = getIndent(node.level);
  (node.comments?.inside ?? []).forEach(comment => writer.add(renderComment(comment, getIndent(node.level + 1))));

  return renderEnd(writer, node, `${indent}</${node.tagName}>`);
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
