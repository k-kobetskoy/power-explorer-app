import { Injectable, inject } from '@angular/core';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { NodeTreeService } from '../node-tree.service';
import { QueryTreeBuilderService } from '../query-tree-builder.service';
import { QueryHistoryService } from '../query-history.service';
import { snapshotOfModel } from '../query-snapshot-reader';
import { SkipValidationService } from '../skip-validation.service';
import { NotificationService } from 'src/app/services/notification.service';
import { parseState } from '../../core/parse';
import { newNodeId } from '../../models/query-snapshot';
import { FetchXmlDiagnostic } from './fetch-xml-reader';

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
    private notificationService: NotificationService,
    private skipValidation: SkipValidationService
  ) { }

  /**
   * Replaces the query with the FetchXML in the editor, atomically. The text is checked and read first;
   * on a syntax error, an unknown tag or an unknown attribute nothing changes and the reason is shown.
   * Otherwise the new tree is built detached from the UI and swapped in with one nodeTree$ emission.
   * Showing the normalized XML is up to the editor. With "Skip validation" on, an unknown attribute is not a
   * reason to refuse: it is kept as it is.
   */
  parseXmlManually(view: EditorView, options: XmlParseOptions = {}): XmlParseResult {
    const result = parseState(view.state, {
      unknownAttributes: this.skipValidation.value ? 'warning' : 'error',
      newId: newNodeId
    });

    if ('errors' in result) {
      const errors = result.errors.map(d => this.describe(view.state, d));
      this.notificationService.showError(`${options.queryNotRun ? 'Query not run.' : 'Parse cancelled.'} ${this.withCount(errors)}`);
      return { success: false, errors, errorPosition: result.errors.find(d => !d.global)?.from };
    }

    this.nodeTreeService.replaceNodeTree(this.treeBuilder.build(snapshotOfModel(result.tree)));
    this.history.captureNow();

    const dropped = result.warnings.filter(d => d.ignoredText).map(d => d.message);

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
