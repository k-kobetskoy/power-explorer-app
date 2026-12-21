import { Injectable, inject } from '@angular/core';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { NodeTreeService } from '../node-tree.service';
import { QueryTreeBuilderService } from '../query-tree-builder.service';
import { QueryHistoryService } from '../query-history.service';
import { QueryRenderService } from '../query-render.service';
import { SkipValidationService } from '../skip-validation.service';
import { NotificationService } from 'src/app/services/notification.service';
import { FetchXmlDiagnostic, readFetchXml } from './fetch-xml-reader';
import { snapshotFromParsed } from './parsed-element-snapshot';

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
  private readonly treeBuilder = inject(QueryTreeBuilderService);
  private readonly history = inject(QueryHistoryService);

  constructor(
    private nodeTreeService: NodeTreeService,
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

    this.nodeTreeService.replaceNodeTree(this.treeBuilder.build(snapshotFromParsed(root)));
    this.queryRenderService.renderXmlRequest();
    this.history.captureNow();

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
}
