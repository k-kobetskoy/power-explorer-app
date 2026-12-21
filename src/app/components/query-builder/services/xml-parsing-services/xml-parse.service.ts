import { Injectable } from '@angular/core';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { QueryNodeTree } from '../../models/query-node-tree';
import { QueryNode } from '../../models/query-node';
import { NODE_TYPES } from '../../models/node-types';
import { ValueAttributeData } from '../../models/constants/attribute-data';
import { NodeTreeService } from '../node-tree.service';
import { NodeFactoryService } from '../attribute-services/node-factory.service';
import { QueryRenderService } from '../query-render.service';
import { SkipValidationService } from '../skip-validation.service';
import { NotificationService } from 'src/app/services/notification.service';
import { FetchXmlDiagnostic, ParsedElement, readFetchXml } from './fetch-xml-reader';

export { PARSER_NODE_NAMES, decodeXmlEntities } from './fetch-xml-reader';

export interface XmlParseResult {
  success: boolean;
  /** Reasons the text was rejected; empty on success. */
  errors: string[];
  /** Where the first reason points to in the text; absent on success and for a reason about the text as a whole. */
  errorPosition?: number;
}

export interface XmlParseOptions {
  /** Parse is the first step of Execute: the error then says that the query was not run. */
  queryNotRun?: boolean;
}

@Injectable({ providedIn: 'root' })
export class XmlParseService {

  constructor(
    private nodeTreeService: NodeTreeService,
    private nodeFactory: NodeFactoryService,
    private queryRenderService: QueryRenderService,
    private notificationService: NotificationService,
    private skipValidation: SkipValidationService
  ) { }

  /**
   * Replaces the query with the FetchXML in the editor, atomically. The text is checked and read first;
   * on a syntax error, an unknown tag or an unknown attribute nothing changes and the reason is shown.
   * Otherwise the new tree is built detached from the UI, swapped in with one nodeTree$ emission and rendered
   * once (the editor then shows the normalized XML). With "Skip validation" on, an unknown attribute is not a
   * reason to refuse: it is kept as it is.
   */
  parseXmlManually(view: EditorView, options: XmlParseOptions = {}): XmlParseResult {
    const { root, diagnostics } = readFetchXml(view.state, {
      unknownAttributes: this.skipValidation.value ? 'warning' : 'error'
    });
    const errorDiagnostics = diagnostics.filter(d => d.severity === 'error');
    const errors = errorDiagnostics.map(d => this.describe(view.state, d));

    if (!root && errors.length === 0) {
      errors.push('There is no FetchXML to parse.');
    }

    if (errors.length > 0 || !root) {
      this.notificationService.showError(`${options.queryNotRun ? 'Query not run.' : 'Parse cancelled.'} ${this.withCount(errors)}`);
      return { success: false, errors, errorPosition: errorDiagnostics.find(d => !d.global)?.from };
    }

    const nodeTree = this.buildNodeTree(root);

    this.nodeTreeService.replaceNodeTree(nodeTree);
    this.queryRenderService.renderXmlRequest();

    const dropped = diagnostics.filter(d => d.ignoredText).map(d => d.message);

    if (dropped.length > 0) {
      this.notificationService.showWarning(`Parsed with a warning. ${this.withCount(dropped)}`);
    }

    return { success: true, errors: [] };
  }

  private withCount(messages: string[]): string {
    return messages.length > 1 ? `${messages[0]} (and ${messages.length - 1} more)` : messages[0];
  }

  private describe(state: EditorState, diagnostic: FetchXmlDiagnostic): string {
    if (diagnostic.global) {
      return diagnostic.message;
    }

    return `Line ${state.doc.lineAt(diagnostic.from).number}: ${diagnostic.message}`;
  }

  /**
   * Builds the query nodes with the usual factories, detached from the UI: no nodeTree$ emission,
   * no selection change, no events. Children are stably sorted by node order, which is the order
   * NodeTreeService.getNodeAbove gives when nodes are added one by one in document order.
   */
  private buildNodeTree(parsedRoot: ParsedElement): QueryNodeTree {
    const nodeTree = new QueryNodeTree();
    const root = this.nodeFactory.createNode(parsedRoot.nodeName, null);
    nodeTree.root = root;
    root.comments = parsedRoot.comments;

    let last = root;
    this.addAttributes(root, parsedRoot);

    const appendChildren = (parentNode: QueryNode, parsedParent: ParsedElement) => {
      const children = [...parsedParent.children]
        .sort((a, b) => NODE_TYPES[a.tagName].order - NODE_TYPES[b.tagName].order);

      for (const parsedChild of children) {
        const node = this.nodeFactory.createNode(parsedChild.nodeName, root);
        node.level = parentNode.level + 1;
        node.parent = parentNode;
        node.comments = parsedChild.comments;
        parentNode.expandable = true;

        last.next = node;
        last = node;

        this.addAttributes(node, parsedChild);
        appendChildren(node, parsedChild);
      }
    };

    appendChildren(root, parsedRoot);

    return nodeTree;
  }

  private addAttributes(node: QueryNode, parsed: ParsedElement): void {
    for (const attribute of parsed.attributes) {
      node.addAttribute(this.nodeFactory.createAttribute(node, attribute.name, attribute.value));
    }

    if (parsed.tagName === 'value' && parsed.text) {
      node.addAttribute(this.nodeFactory.createAttribute(node, ValueAttributeData.InnerText.EditorName, parsed.text));
    }
  }
}
