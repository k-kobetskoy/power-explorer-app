import { LiveAnnouncer } from '@angular/cdk/a11y';
import { Injectable, inject } from '@angular/core';
import { NotificationService } from 'src/app/services/notification.service';
import { parse } from '../core/parse';
import { SavedQueryLink, SavedQueryLinkState } from '../saved-queries/saved-query-link';
import { newNodeId } from '../store/node-id';
import { QueryStore } from '../store/query-store';
import { UnparsedEditsService, inEditorForm } from './unparsed-edits.service';

/** A query from outside the tab: a view, a saved query or a file */
export interface LoadedQuery {
  name: string;
  xml: string;
  /** The saved query it is. Without it the tab is linked to none */
  link?: SavedQueryLink;
}

@Injectable()
export class QueryLoaderService {
  private readonly store = inject(QueryStore);
  private readonly unparsedEdits = inject(UnparsedEditsService);
  private readonly savedQuery = inject(SavedQueryLinkState);
  private readonly notifications = inject(NotificationService);
  private readonly announcer = inject(LiveAnnouncer);

  /**
   * Puts the query into this tab, which holds nothing: there is nothing to undo afterwards. False when the text cannot
   * be read: it is in the editor then, with the cursor on the error.
   */
  load({ name, xml, link }: LoadedQuery, inNewTab: boolean): boolean {
    this.savedQuery.set(link ?? null);
    this.savedQuery.suggestedName = link ? '' : name;

    const text = inEditorForm(xml);
    const result = parse(text, { unknownAttributes: 'warning', newId: newNodeId });
    this.unparsedEdits.showXmlTab$.next();

    if ('errors' in result) {
      const [{ from, message, global }] = result.errors;
      const line = global ? '' : `Line ${text.slice(0, from).split('\n').length}: `;
      this.unparsedEdits.showUnreadText(text, global ? 0 : from);
      this.notifications.showError(`Could not read the query of “${name}”. ${line}${message}`);
      return false;
    }

    this.store.restore(result.tree);
    const [dropped, ...others] = result.warnings.filter(warning => warning.ignoredText);
    if (dropped) {
      this.notifications.showWarning(`Opened with a warning. ${dropped.message}${others.length ? ` (and ${others.length} more)` : ''}`);
    }
    this.unparsedEdits.focusTree$.next();
    void this.announcer.announce(`Opened ${name}${inNewTab ? ' in a new tab' : ''}`, 'polite');
    return true;
  }
}
