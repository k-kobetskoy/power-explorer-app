import { DestroyRef, Injectable, Injector, inject } from '@angular/core';
import { HlmDialogService } from '@spartan-ng/helm/dialog';
import { Observable, combineLatest, distinctUntilChanged, firstValueFrom, map, of, shareReplay, switchMap } from 'rxjs';
import { AuthProvider } from 'src/app/platform/auth-provider';
import { EnvironmentUrls, isSameEnvironment } from 'src/app/services/environment-url';
import { FileService, UnreadableFileError, safeFileName } from 'src/app/services/file.service';
import { NotificationService } from 'src/app/services/notification.service';
import { SESSION_ID } from 'src/app/services/session-id';
import { SessionStore } from 'src/app/services/session-store';
import { TabCommands } from '../../../tabs/tab-commands';
import { SharedForState } from '../share-link/shared-for';
import { focusKeepingListClosed } from '../control-panel/query-forms/helpers/clear-field';
import { attributeValue } from '../core/model-node';
import { parse } from '../core/parse';
import { render } from '../core/render';
import { AttributeNames } from '../models/constants/attribute-names';
import { BuilderCommandsService } from '../services/builder-commands.service';
import { EditorTextService } from '../services/editor-text.service';
import { LoadedQuery, QueryLoaderService } from '../services/query-loader.service';
import { UnparsedEditsService, inEditorForm } from '../services/unparsed-edits.service';
import { newNodeId } from '../store/node-id';
import { QueryStore } from '../store/query-store';
import { ChangedQueryChoice, ChangedQueryDialogComponent } from './changed-query-dialog.component';
import { SaveQueryContext, SaveQueryDialogComponent } from './save-query-dialog.component';
import { SavedQueriesContext, SavedQueriesDialogComponent } from './saved-queries-dialog.component';
import { SavedEnvironment, SavedQuery, freeName, savedEnvironment } from './saved-query';
import { SavedQueryLinkState } from './saved-query-link';
import { QueryChangedError, QueryGoneError, SavedQueryStorage, StorageFullError } from './saved-query-storage';
import { isExportText } from './saved-query-transfer';

/** What the row above the query text says about the saved query of the tab */
export interface SavedQueryStatus {
  folder: string;
  name: string;
  unsaved: boolean;
  /** Set when the query was saved for another environment than the one of the tab */
  otherEnvironment: { name: string, description: string } | null;
}

const UNREADABLE = 'The saved queries could not be read.';

/** The saved queries as a tab uses them: saves its query, opens one into it or a new tab, and reads and writes files. */
@Injectable()
export class SavedQueriesService {
  private readonly dialog = inject(HlmDialogService);
  private readonly storage = inject(SavedQueryStorage);
  private readonly link = inject(SavedQueryLinkState);
  private readonly loader = inject(QueryLoaderService);
  private readonly store = inject(QueryStore);
  private readonly editorText = inject(EditorTextService);
  private readonly unparsedEdits = inject(UnparsedEditsService);
  private readonly commands = inject(BuilderCommandsService);
  private readonly notifications = inject(NotificationService);
  private readonly session = inject(SessionStore);
  private readonly tabs = inject(TabCommands);
  private readonly authProvider = inject(AuthProvider);
  private readonly sessionId = inject(SESSION_ID);
  private readonly files = inject(FileService);
  private readonly injector = inject(Injector);
  private destroyed = false;
  /** A dialog of this service is open, or a save is under way */
  private busy = false;
  /** The last stored text that was read, as the tree would write it */
  private storedText: { xml: string, rendered: string | null } | null = null;

  /** Null when the tab has no saved query, or it was deleted */
  readonly status$: Observable<SavedQueryStatus | null> = this.link.link$.pipe(
    switchMap(link => !link ? of(null) : combineLatest([
      this.storage.watch(),
      this.store.tree$,
      this.editorText.text$,
      this.unparsedEdits.hasEdits$,
      this.session.environment$
    ]).pipe(map(([queries]) => {
      const saved = queries?.find(query => query.id === link.id);
      return saved ? this.status(saved) : null;
    }))),
    shareReplay({ bufferSize: 1, refCount: true }));

  /** `isEmpty` for what is on the screen all the time */
  readonly isEmpty$: Observable<boolean> = combineLatest([
    this.store.tree$,
    this.editorText.text$,
    this.unparsedEdits.hasEdits$
  ]).pipe(map(() => this.isEmpty), distinctUntilChanged());

  constructor() {
    inject(DestroyRef).onDestroy(() => this.destroyed = true);
  }

  /** Whether the tab has no query to save */
  get isEmpty(): boolean {
    return this.store.isEmpty && !this.hasText;
  }

  /** Whether another query can take the place of the one of the tab */
  get isFree(): boolean {
    return this.store.isUntouched && !this.hasText;
  }

  /** Text in the editor that the tree does not have */
  private get hasText(): boolean {
    return this.unparsedEdits.hasEdits || this.editorText.restored !== null;
  }

  /** The text `saveToFile` writes, or null when there is no query */
  textToShare(): string | null {
    this.applyTypedText();
    return this.isEmpty ? null : this.text;
  }

  /** A query from a share link. It is not run */
  async openShared(xml: string, environment: EnvironmentUrls | null): Promise<void> {
    this.applyTypedText();
    await this.open({ name: 'Shared query', xml }, injector => injector.get(SharedForState).set(environment));
  }

  openList(): Promise<void> {
    return this.exclusive(async () => {
      this.applyTypedText();
      const context: SavedQueriesContext = {
        inNewTab: !this.isFree,
        linkedId: this.link.link?.id ?? null,
        environment: savedEnvironment(this.session.environment)
      };
      const query = await this.ask<SavedQuery, SavedQueriesContext>(SavedQueriesDialogComponent, context,
        'block overflow-hidden p-0 sm:max-w-[560px] motion-reduce:animate-none');
      if (query) {
        await this.open({ name: query.name, xml: query.xml, link: { id: query.id, revision: query.revision } });
      }
    });
  }

  openXmlFile(): Promise<void> {
    return this.exclusive(async () => {
      this.applyTypedText();
      const file = await this.files.pickTextFile('.xml,.txt').catch((error: UnreadableFileError) => {
        this.notifications.showError(`“${error.fileName}” could not be read.`);
        return null;
      });
      if (!file || this.destroyed) return;

      if (isExportText(file.text)) {
        this.notifications.showError('This is an export of saved queries. Import it in Saved queries.');
      } else if (!/<fetch[\s/>]/.test(file.text)) {
        this.notifications.showError(`“${file.name}” has no FetchXML query.`);
      } else {
        await this.open({ name: file.name.replace(/\.[^.]*$/, ''), xml: file.text });
      }
    });
  }

  /** Saves into the saved query of the tab. Asks for a name when it has none */
  save(): Promise<void> {
    return this.exclusive(async () => {
      this.applyTypedText();
      if (this.isEmpty) return;

      const link = this.link.link;
      const saved = link ? await this.find(link.id) : null;
      if (saved === undefined) return;
      if (saved) {
        await this.overwrite(saved, link!.revision);
      } else {
        await this.saveNew();
      }
    });
  }

  saveAs(): Promise<void> {
    return this.exclusive(async () => {
      this.applyTypedText();
      if (!this.isEmpty) await this.saveCopy();
    });
  }

  async saveToFile(): Promise<void> {
    const text = this.textToShare();
    if (text === null) return;
    const link = this.link.link;
    const saved = link ? await this.storage.list().then(all => all.find(query => query.id === link.id), () => undefined) : undefined;
    const entity = this.store.state.tree.children.find(child => child.tag === 'entity');
    const table = entity ? attributeValue(entity, AttributeNames.entityName) : undefined;
    const name = saved?.name || this.link.suggestedName || table || 'query';

    this.files.save(`${safeFileName(name, 'query')}.xml`, text, 'application/xml');
  }

  /** The text as the editor has it, or would have it when it is not on the page */
  private get text(): string {
    if (this.unparsedEdits.hasEdits) return this.editorText.text;
    return this.editorText.restored ?? render(this.store.state.tree).text;
  }

  private async exclusive(action: () => Promise<void>): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      await action();
    } finally {
      this.busy = false;
    }
  }

  // A form field applies its text as the focus leaves. It gets the focus back, so a dialog returns it there
  private applyTypedText(): void {
    if (!this.unparsedEdits.hasEdits) {
      focusKeepingListClosed(this.commands.leaveFormField());
    }
  }

  private ask<TResult, TContext>(component: new (...args: never[]) => unknown, context: TContext, contentClass: string,
    options: { role?: 'alertdialog', showCloseButton?: boolean, autoFocus?: string } = {}): Promise<TResult | undefined> {
    const dialogRef = this.dialog.open<TResult, TContext>(component, {
      context,
      contentClass,
      // Takes the focus out of the page; the dialog then moves it to the right control
      autoFocus: 'dialog',
      ...options
    });
    return firstValueFrom(dialogRef.closed$, { defaultValue: undefined });
  }

  /** Null when the query was deleted, undefined when the queries cannot be read */
  private async find(id: string): Promise<SavedQuery | null | undefined> {
    try {
      return (await this.storage.list()).find(query => query.id === id) ?? null;
    } catch {
      this.notifications.showError(UNREADABLE);
      return undefined;
    }
  }

  private async overwrite(saved: SavedQuery, revision: number): Promise<void> {
    try {
      const written = await this.storage.update(saved.id, revision, this.text);
      this.link.set(written);
      this.notifications.showSuccess(`Saved “${written.name}”.`);
    } catch (error) {
      if (error instanceof QueryChangedError) {
        await this.askAboutChange(saved.id);
      } else if (error instanceof QueryGoneError) {
        await this.saveNew();
      } else if (error instanceof StorageFullError) {
        this.notifications.showError(`“${saved.name}” was not saved: there is no free space.`, 'Save to file', 10000,
          () => void this.saveToFile());
      } else {
        this.notifications.showError(`“${saved.name}” was not saved.`);
      }
    }
  }

  private async askAboutChange(id: string): Promise<void> {
    const saved = await this.find(id);
    if (!saved) return;

    const choice = await this.ask<ChangedQueryChoice, { name: string }>(ChangedQueryDialogComponent, { name: saved.name },
      'sm:max-w-[460px] motion-reduce:animate-none', { role: 'alertdialog', showCloseButton: false, autoFocus: '[data-autofocus]' });

    if (choice === 'save-as') {
      await this.saveCopy();
    } else if (choice === 'replace') {
      const current = await this.find(id);
      if (current) await this.overwrite(current, current.revision);
    }
  }

  private saveNew(): Promise<void> {
    return this.askWhereToSave({ title: 'Save query', folder: '', name: this.link.suggestedName, xml: this.text });
  }

  private async saveCopy(): Promise<void> {
    const link = this.link.link;
    const all = await this.storage.list().catch(() => null);
    if (!all) {
      this.notifications.showError(UNREADABLE);
      return;
    }

    const source = all.find(query => query.id === link?.id);
    if (!source) {
      await this.saveNew();
      return;
    }
    const environment = savedEnvironment(this.session.environment);
    const name = freeName(all, { environment, folder: source.folder, name: source.name });
    await this.askWhereToSave({ title: 'Save as', folder: source.folder, name, xml: this.text });
  }

  private async askWhereToSave(context: Omit<SaveQueryContext, 'environment'>): Promise<void> {
    const saved = await this.ask<SavedQuery, SaveQueryContext>(SaveQueryDialogComponent,
      { ...context, environment: savedEnvironment(this.session.environment) },
      'block overflow-hidden p-0 sm:max-w-[420px] motion-reduce:animate-none');
    if (saved) this.link.set(saved);
  }

  /** Into this tab while it has no query of its own, else into a new one with the same environment */
  private async open(query: LoadedQuery, loaded?: (injector: Injector) => void): Promise<void> {
    if (this.isFree) {
      this.loader.load(query, false);
      loaded?.(this.injector);
      return;
    }

    const { account, environment } = this.session;
    const fill = (injector: Injector) => {
      injector.get(QueryLoaderService).load(query, true);
      loaded?.(injector);
    };
    if (!environment) {
      this.tabs.actions?.openUnconnected(fill);
      return;
    }

    const sessionId = crypto.randomUUID();
    try {
      await this.authProvider.copySession(this.sessionId, sessionId);
    } catch {
      this.notifications.showError('The query could not be opened.');
      return;
    }
    // A session without a tab would come back as one at the next start
    if (this.destroyed) {
      await this.authProvider.closeSession(sessionId);
      return;
    }
    this.tabs.actions?.openConnected(sessionId, { account, environment }, fill);
  }

  private status(saved: SavedQuery): SavedQueryStatus {
    return {
      folder: saved.folder,
      name: saved.name,
      unsaved: this.differsFrom(saved.xml),
      otherEnvironment: this.otherEnvironment(saved.environment)
    };
  }

  private otherEnvironment(environment: SavedEnvironment | null): SavedQueryStatus['otherEnvironment'] {
    const current = this.session.environment;
    if (!environment || !current || isSameEnvironment({ apiUrl: environment.url }, current)) return null;
    return {
      name: environment.name,
      description: `Saved for ${environment.name}. This tab is connected to ${current.friendlyName}.`
    };
  }

  // Both sides as the tree writes them, so that another layout of the stored text is no change
  private differsFrom(xml: string): boolean {
    const stored = this.unparsedEdits.hasEdits || this.editorText.restored !== null ? null : this.rendered(xml);
    return inEditorForm(this.text) !== (stored ?? inEditorForm(xml));
  }

  /** Null when the stored text cannot be read */
  private rendered(xml: string): string | null {
    if (this.storedText?.xml !== xml) {
      const result = parse(inEditorForm(xml), { unknownAttributes: 'warning', newId: newNodeId });
      this.storedText = { xml, rendered: 'errors' in result ? null : inEditorForm(render(result.tree).text) };
    }
    return this.storedText.rendered;
  }
}
