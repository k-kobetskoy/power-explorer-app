import { Injectable, inject } from '@angular/core';
import { EditorView } from '@codemirror/view';
import { QueryStore } from '../../store/query-store';
import { SkipValidationService } from '../skip-validation.service';
import { NotificationService } from 'src/app/services/notification.service';
import { parseState } from '../../core/parse';
import { newNodeId } from '../../store/node-id';
import { describeDiagnostic, firstOfMessages } from './fetch-xml-reader';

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

@Injectable()
export class XmlParseService {
  private readonly store = inject(QueryStore);

  constructor(
    private notificationService: NotificationService,
    private skipValidation: SkipValidationService
  ) { }

  /**
   * Replaces the query with the FetchXML in the editor, atomically. The text is checked and read first;
   * on a syntax error, an unknown tag or an unknown attribute nothing changes and the reason is shown.
   * Otherwise the new tree takes the place of the old one in one step.
   * Showing the normalized XML is up to the editor. With "Skip validation" on, an unknown attribute is not a
   * reason to refuse: it is kept as it is.
   */
  parseXmlManually(view: EditorView, options: XmlParseOptions = {}): XmlParseResult {
    const result = parseState(view.state, {
      unknownAttributes: this.skipValidation.value ? 'warning' : 'error',
      newId: newNodeId
    });

    if ('errors' in result) {
      const errors = result.errors.map(d => describeDiagnostic(view.state, d));
      this.notificationService.showError(`${options.queryNotRun ? 'Query not run.' : 'Parse cancelled.'} ${firstOfMessages(errors)}`);
      return { success: false, errors, errorPosition: result.errors.find(d => !d.global)?.from };
    }

    this.store.replaceTree(result.tree);

    const dropped = result.warnings.filter(d => d.ignoredText).map(d => d.message);

    if (dropped.length > 0) {
      this.notificationService.showWarning(`Parsed with a warning. ${firstOfMessages(dropped)}`);
    }

    return { success: true, errors: [] };
  }
}
