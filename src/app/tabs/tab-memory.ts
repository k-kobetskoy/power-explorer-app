import { Injectable, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Observable, ReplaySubject, filter, merge } from 'rxjs';
import { parse } from '../components/query-builder/core/parse';
import { render } from '../components/query-builder/core/render';
import { SavedQueryLinkState } from '../components/query-builder/saved-queries/saved-query-link';
import { BuilderCommandsService } from '../components/query-builder/services/builder-commands.service';
import { EditorTextService } from '../components/query-builder/services/editor-text.service';
import { UnparsedEditsService } from '../components/query-builder/services/unparsed-edits.service';
import { newNodeId } from '../components/query-builder/store/node-id';
import { QueryStore } from '../components/query-builder/store/query-store';
import { DefaultQueryService } from '../services/default-query.service';
import { SessionStore } from '../services/session-store';
import { TabActivity } from './tab-activity';
import { CurrentQuery } from './tab-commands';
import { TabScreen } from './tab-screen';
import { SavedTab } from './tab-storage';

/** What one tab keeps for the next start, and how it comes back */
@Injectable()
export class TabMemory {
  private readonly activity = inject(TabActivity);
  private readonly screen = inject(TabScreen);
  private readonly session = inject(SessionStore);
  private readonly store = inject(QueryStore);
  private readonly editorText = inject(EditorTextService);
  private readonly unparsedEdits = inject(UnparsedEditsService);
  private readonly commands = inject(BuilderCommandsService);
  private readonly savedQuery = inject(SavedQueryLinkState);
  private readonly defaultQuery = inject(DefaultQueryService);

  private shownAt = 0;
  /** Until the session is read, the tab does not know what it has: the stored entry stays as it is */
  private ready = false;
  private readonly ready$ = new ReplaySubject<void>(1);
  /** Emits once the session of the tab has been read, also to a late subscriber */
  readonly loaded$: Observable<void> = this.ready$;

  /** Emits when what `entry` returns may have changed */
  readonly changes$: Observable<unknown>;

  constructor() {
    this.activity.active$.pipe(filter(Boolean), takeUntilDestroyed()).subscribe(() => this.shownAt = Date.now());
    this.changes$ = merge(
      this.ready$, this.activity.active$, this.screen.name$, this.session.environment$, this.session.account$,
      this.store.tree$, this.editorText.text$, this.savedQuery.link$, this.defaultQuery.query$);
  }

  /** Puts back the query of a saved tab. A query that cannot be read goes to the editor as it is */
  restore({ shownAt, xml, unparsed, savedQuery }: SavedTab): void {
    // A reopened tab is on screen already, so its time is newer than the saved one
    this.shownAt = Math.max(this.shownAt, shownAt);
    this.savedQuery.set(savedQuery ?? null);
    let text = unparsed;
    if (xml) {
      const result = parse(xml, { unknownAttributes: 'warning', newId: newNodeId });
      if ('errors' in result) {
        text ??= xml;
      } else {
        this.store.restore(result.tree);
      }
    }
    if (text !== undefined) {
      this.editorText.restore(text);
    }
    if (xml || text !== undefined) {
      this.screen.keepBuilder();
    }
  }

  /** The session of the tab has been read */
  loaded(): void {
    this.ready = true;
    this.ready$.next();
  }

  /** Nothing to come back to. Also true for a new tab whose session is not read yet */
  get isBlank(): boolean {
    return this.screen.name !== 'loading' && !this.session.account && !this.session.environment
      && (this.store.isEmpty || (this.store.isUntouched && this.screen.name === 'start'))
      && this.unparsedText === null && !this.savedQuery.link;
  }

  /** What to keep of the tab. Null when there is nothing to come back to, undefined while that is not known yet */
  entry(position: number): SavedTab | null | undefined {
    const { name } = this.screen;
    if (!this.ready || name === 'loading') {
      return undefined;
    }
    if (this.isBlank) {
      return null;
    }
    // An empty text means "start as a new tab does", which is the same query only while no default query is set
    const xml = this.store.isEmpty && !this.defaultQuery.query ? '' : render(this.store.state.tree).text;
    const unparsed = this.unparsedText;
    const { link } = this.savedQuery;
    return {
      position, shownAt: this.shownAt, screen: name, xml,
      ...(unparsed !== null && { unparsed }), ...(link && { savedQuery: link })
    };
  }

  currentQuery(): CurrentQuery {
    if (this.unparsedText !== null) {
      return { reason: 'unparsed' };
    }
    if (this.screen.name !== 'builder' || this.store.isEmpty) {
      return { reason: 'none' };
    }
    return { xml: render(this.store.state.tree).text };
  }

  // A tab that was not shown has no editor: its text is still the one that was restored
  private get unparsedText(): string | null {
    return this.unparsedEdits.hasEdits ? this.editorText.text : this.editorText.restored;
  }

  /** A field of a form applies its text as the focus leaves, which a closing page does not wait for */
  applyTypedText(): void {
    if (this.activity.active && !this.unparsedEdits.hasEdits) {
      this.commands.leaveFormField();
    }
  }
}
