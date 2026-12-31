import { LiveAnnouncer } from '@angular/cdk/a11y';
import { Dialog } from '@angular/cdk/dialog';
import { FetchBackend, HttpErrorResponse, HttpRequest } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { ApplicationRef, ChangeDetectionStrategy, Component, ComponentRef, Type, ViewChild, ViewContainerRef } from '@angular/core';
import { createApplication } from '@angular/platform-browser';
import { undoDepth } from '@codemirror/commands';
import { EditorView } from '@codemirror/view';
import { BrnDialogService } from '@spartan-ng/brain/dialog';
import { BrnOverlayService } from '@spartan-ng/brain/overlay';
import { HlmDialogService } from '@spartan-ng/helm/dialog';
import { NEVER, Subject, switchMap, throwError, timer } from 'rxjs';
import { appConfig } from '../app.config';
import shareRecord from '../components/query-builder/share-link/share-record.fixture.json';
import { setAttribute } from '../components/query-builder/core/field-commands';
import { render } from '../components/query-builder/core/render';
import { addNode } from '../components/query-builder/core/structure-commands';
import { select } from '../components/query-builder/core/view-commands';
import { PageSizePreference } from '../components/query-builder/result-table/page-size';
import { isMacPlatform } from '../components/query-builder/services/shortcuts/shortcut-table';
import { ConnectionsDesktopComponent } from '../components/toolbar/connections/connections-desktop/connections-desktop.component';
import { BuilderCommandsService } from '../components/query-builder/services/builder-commands.service';
import { MetadataSnapshotService } from '../components/query-builder/services/metadata-snapshot.service';
import { QueryActionsService } from '../components/query-builder/services/shortcuts/query-actions.service';
import { UnparsedEditsService } from '../components/query-builder/services/unparsed-edits.service';
import type { SharedLink } from '../../../shared/share-link';
import { SharedLinks } from '../platform/shared-links';
import { DefaultQueryService } from '../services/default-query.service';
import { SAVED_TAB_PREFIX } from './tab-storage';
import { SignInState } from './sign-in-state';
import { ShortcutHint, ShortcutHintService } from '../components/query-builder/services/shortcuts/shortcut-hint.service';
import { ShortcutKeysService } from '../components/query-builder/services/shortcuts/shortcut-keys.service';
import { XmlExecutorService } from '../components/query-builder/services/xml-executor.service';
import { QueryStore } from '../components/query-builder/store/query-store';
import { AccountInfo } from '../models/account-info';
import { EnvironmentModel } from '../models/environment-model';
import { AuthProvider, SessionAccount } from '../platform/auth-provider';
import { ConnectionStore, SessionEnvironment } from '../platform/connection-store';
import { DefaultTopService } from '../services/default-top.service';
import { DuplicateAttributesService } from '../services/duplicate-attributes.service';
import { ErrorDialogService } from '../services/error-dialog.service';
import { TabAttention } from './tab-attention';
import { MetadataCacheSettingsService } from '../services/metadata-cache-settings.service';
import { ResultHeaderTypeService } from '../services/result-header-type.service';
import { ResultValueFormatService } from '../services/result-value-format.service';
import { SessionStore } from '../services/session-store';
import { SessionService } from '../services/session.service';
import { ShortcutHintsService } from '../services/shortcut-hints.service';
import { SkipValidationExecuteSourceService } from '../services/skip-validation-execute-source.service';
import { ThemeService } from '../services/theme.service';
import { QueryTabHostComponent } from './query-tab-host.component';
import { QUERY_TAB_SERVICES } from './query-tab-providers';
import { QueryTab, QueryTabs } from './query-tabs';

@Component({ selector: 'app-tabs-spec', template: '<ng-container #outlet />', changeDetection: ChangeDetectionStrategy.Eager })
class SpecHostComponent {
  @ViewChild('outlet', { read: ViewContainerRef, static: true }) outlet: ViewContainerRef;
}

// The specs load no global styles: the panes that have to scroll get a height here
const SPEC_STYLES = `
  app-tabs-spec app-query-builder { display: flex; height: 800px; }
  app-tabs-spec .query-builder { flex: 1; min-height: 0; }
  app-tabs-spec .cm-editor { height: 200px !important; }
  app-tabs-spec .tree { height: 120px !important; overflow: auto !important; }
  app-tabs-spec .table-scroll-container { height: 400px !important; overflow: auto !important; }
`;

const COLUMNS = Array.from({ length: 30 }, (_, index) => `column${index}`);
const ROWS = Array.from({ length: 200 }, (_, index) => ({ accountid: `${index}`, column0: `value ${index}` }));

/** What one tab is connected to: its own account, environment and token. */
function fakeSession(name: string) {
  const url = `https://${name}.example.com`;
  const environment: EnvironmentModel = { url, apiUrl: url, friendlyName: `Environment ${name}`, urlName: name };
  const account: AccountInfo = { name: `User ${name}`, username: `${name}@example.com`, homeAccountId: name };
  const environmentChanged$ = new Subject<SessionEnvironment>();
  const accountChanged$ = new Subject<SessionAccount>();

  return {
    name,
    environment,
    account,
    environmentChanged$,
    accountChanged$,
    providers: [
      {
        provide: AuthProvider,
        useValue: {
          startSession: async () => [name],
          claimSession: async () => {},
          getActiveAccount: async () => account,
          getToken: async () => ({ success: true, accessToken: `token-${name}` }),
          activeAccountChanged$: accountChanged$,
          signInCompleted$: NEVER
        }
      },
      {
        provide: ConnectionStore,
        useValue: {
          getActive: async () => environment,
          getEnvironments: async () => [environment],
          activeChanged$: environmentChanged$,
          signInStarted$: NEVER
        }
      },
      provideHttpClientTesting()
    ]
  };
}

type FakeSession = ReturnType<typeof fakeSession>;

/**
 * For the tabs that the query builder page opens itself. Such a tab has its own `HttpClient` with the real backend,
 * and the testing backend of the page does not reach it. Their requests fail as if the host did not answer.
 */
function keepTabRequestsOffTheNetwork(): void {
  const noAnswer = (request: HttpRequest<unknown>) =>
    timer(0).pipe(switchMap(() => throwError(() => new HttpErrorResponse({ status: 0, url: request.urlWithParams }))));
  vi.spyOn(FetchBackend.prototype, 'handle').mockImplementation(noAnswer);
}

interface OpenTab {
  tab: QueryTab;
  session: FakeSession;
  store: QueryStore;
  http: HttpTestingController;
  element: HTMLElement;
  /** Every request the tab sent, answered or not. */
  requests: TestRequest[];
}

describe('QueryTabs', () => {
  let app: ApplicationRef;
  let tabs: QueryTabs;
  let host: HTMLElement;
  let styles: HTMLStyleElement;
  let open: OpenTab[];

  const service = <T>(tab: OpenTab, type: Type<T>) => tab.tab.injector.get(type);
  const wait = (milliseconds = 30) => new Promise(resolve => setTimeout(resolve, milliseconds));

  function respond(tab: OpenTab): void {
    for (const request of tab.http.match(() => true)) {
      tab.requests.push(request);
      if (request.cancelled) continue;
      const url = decodeURIComponent(request.request.url);
      if (url.includes('fetchXml=')) {
        request.flush({ value: ROWS });
      } else if (url.includes('/Attributes?')) {
        request.flush({ value: COLUMNS.map(name => ({ LogicalName: name, AttributeType: 'String', IsValidForForm: true, IsValidForRead: true })) });
      } else if (url.includes('EntityDefinitions?')) {
        request.flush({ value: [{ LogicalName: 'account', EntitySetName: 'accounts', PrimaryIdAttribute: 'accountid' }] });
      } else {
        request.flush({ value: [] });
      }
    }
  }

  /** Lets timers, answers and change detection run until nothing is left to do. */
  async function settle(): Promise<void> {
    for (let round = 0; round < 4; round++) {
      await wait();
      open.forEach(respond);
    }
    await app.whenStable();
  }

  async function openTab(name: string): Promise<OpenTab> {
    const session = fakeSession(name);
    const tab = tabs.open(name, session.providers);
    const opened: OpenTab = {
      tab,
      session,
      store: tab.injector.get(QueryStore),
      http: tab.injector.get(HttpTestingController),
      element: tab.element,
      requests: []
    };
    open.push(opened);
    await settle();
    return opened;
  }

  async function show(tab: OpenTab): Promise<void> {
    tabs.show(tab.tab);
    await settle();
  }

  async function close(tab: OpenTab): Promise<void> {
    open.splice(open.indexOf(tab), 1);
    tabs.close(tab.tab);
    await settle();
  }

  const entityId = (tab: OpenTab) => tab.store.state.tree.children[0].id;

  /** A query of the account table with the given number of attributes. */
  async function buildQuery(tab: OpenTab, attributes: number): Promise<void> {
    tab.store.dispatch(setAttribute(entityId(tab), 'name', 'account'));
    for (const column of COLUMNS.slice(0, attributes)) {
      tab.store.dispatch(addNode(entityId(tab), 'attribute'));
      tab.store.dispatch(setAttribute(tab.store.state.selectedId, 'name', column));
    }
    await settle();
  }

  const queryText = (tab: OpenTab) => render(tab.store.state.tree).text;
  const editorOf = (tab: OpenTab) => EditorView.findFromDOM(tab.element.querySelector<HTMLElement>('.cm-editor')!)!;
  const treeOf = (tab: OpenTab) => tab.element.querySelector<HTMLElement>('.tree')!;
  const resultRows = (tab: OpenTab) => tab.element.querySelectorAll('tr.result-row').length;

  const openConnections = (tab: OpenTab) => service(tab, HlmDialogService).open(ConnectionsDesktopComponent);

  function execute(tab: OpenTab): void {
    service(tab, QueryActionsService).get('execute')!.run();
  }

  function press(key: string, modifiers: KeyboardEventInit = { ctrlKey: true }): void {
    (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...modifiers }));
  }

  beforeEach(async () => {
    localStorage.clear();
    styles = document.head.appendChild(document.createElement('style'));
    styles.textContent = SPEC_STYLES;
    // A clean root with the providers of the app: a shared service that needs a tab service fails here
    app = await createApplication(appConfig);
    host = document.body.appendChild(document.createElement('app-tabs-spec'));
    tabs = new QueryTabs(app.bootstrap(SpecHostComponent, host).instance.outlet, app.injector);
    open = [];
  });

  afterEach(() => {
    tabs.closeAll();
    app.destroy();
    host.remove();
    styles.remove();
  });

  it('gives each tab its own instance of every tab service, and the root has none of them', async () => {
    const a = await openTab('a');
    const b = await openTab('b');
    const inRootAsWell: unknown[] = [Dialog, BrnDialogService, HlmDialogService, BrnOverlayService];
    const services = QUERY_TAB_SERVICES.filter((provider): provider is Type<unknown> => typeof provider === 'function');

    expect(services.length).toBeGreaterThan(30);
    for (const type of services) {
      expect(service(a, type), type.name).not.toBe(service(b, type));
      if (!inRootAsWell.includes(type)) expect(app.injector.get(type, null), type.name).toBeNull();
    }
    for (const token of inRootAsWell as Type<unknown>[]) {
      expect(service(a, token), token.name).not.toBe(service(b, token));
      expect(service(a, token), token.name).not.toBe(app.injector.get(token));
    }
  });

  it('keeps the query, the history, the selection and the result of a tab to itself', async () => {
    const a = await openTab('a');
    const b = await openTab('b');
    const untouched = queryText(a);
    const selectionOfA = a.store.state.selectedId;

    await buildQuery(b, 2);

    expect(queryText(a)).toBe(untouched);
    expect(a.store.state.selectedId).toBe(selectionOfA);
    expect(a.store.canUndo).toBe(false);
    expect(b.store.canUndo).toBe(true);

    b.store.dispatch(select(b.store.state.tree.id));
    expect(a.store.state.selectedId).toBe(selectionOfA);

    execute(b);
    await settle();

    expect(resultRows(b)).toBeGreaterThan(0);
    await show(a);
    expect(resultRows(a)).toBe(0);
    expect(service(a, XmlExecutorService).getRawDataverseRawResult().value).toBeNull();
    expect(a.element.textContent).not.toContain('column1');
  });

  it('keeps the account and the environment of a tab to itself', async () => {
    const a = await openTab('a');
    const b = await openTab('b');

    for (const tab of [a, b]) {
      expect(service(tab, SessionStore).environment).toEqual(tab.session.environment);
      expect(service(tab, SessionStore).account).toEqual(tab.session.account);
    }

    a.session.accountChanged$.next({ sessionId: 'a', account: null });
    a.session.environmentChanged$.next({ sessionId: 'a', environment: null });
    await settle();

    expect(service(a, SessionStore).environment).toBeNull();
    expect(service(a, SessionStore).account).toBeNull();
    expect(service(b, SessionStore).environment).toEqual(b.session.environment);
    expect(service(b, SessionStore).account).toEqual(b.session.account);
  });

  it('gives every session of one shared platform its own events and tokens', async () => {
    const shared = fakeSession('shared');
    const asked: string[] = [];
    const signInCompleted$ = new Subject<string>();
    const providers = [
      {
        provide: AuthProvider,
        useValue: {
          getActiveAccount: async () => shared.account,
          getToken: async (sessionId: string) => {
            asked.push(sessionId);
            return { success: true, accessToken: `token-${sessionId}` };
          },
          activeAccountChanged$: shared.accountChanged$,
          signInCompleted$
        }
      },
      shared.providers[1],
      provideHttpClientTesting()
    ];
    const [a, b] = ['one', 'two'].map(id => tabs.open(id, providers));
    await settle();
    const completed: string[] = [];
    for (const tab of [a, b]) {
      const id = tab === a ? 'one' : 'two';
      tab.injector.get(SessionStore).signInCompleted$.subscribe(() => completed.push(id));
    }

    shared.accountChanged$.next({ sessionId: 'one', account: null });
    shared.environmentChanged$.next({ sessionId: 'two', environment: null });
    signInCompleted$.next('two');
    // the completed sign-in makes the second tab load its metadata again
    asked.length = 0;
    for (const tab of [a, b]) {
      tab.injector.get(SessionService).getToken(shared.environment).subscribe();
    }

    expect(a.injector.get(SessionStore).account).toBeNull();
    expect(a.injector.get(SessionStore).environment).toEqual(shared.environment);
    expect(b.injector.get(SessionStore).account).toEqual(shared.account);
    expect(b.injector.get(SessionStore).environment).toBeNull();
    expect(completed).toEqual(['two']);
    expect(asked).toEqual(['one', 'two']);
  });

  it('loads metadata from the environment of the tab that needs it, into the tab', async () => {
    const a = await openTab('a');
    const b = await openTab('b');

    await buildQuery(b, 1);

    const entities = (tab: OpenTab) => service(tab, MetadataSnapshotService).current.entities().state;
    expect(entities(b)).toBe('loaded');
    expect(b.requests.some(request => request.request.url.includes('/Attributes?'))).toBe(true);
    expect(a.requests.some(request => request.request.url.includes('/Attributes?'))).toBe(false);
    for (const tab of [a, b]) {
      expect(tab.requests.every(request => request.request.url.startsWith(tab.session.environment.url))).toBe(true);
    }
  });

  it('sends each request with the token of its own tab, also from a hidden one', async () => {
    const a = await openTab('a');
    const b = await openTab('b');

    for (const tab of [a, b]) {
      service(tab, XmlExecutorService).executeText('<fetch><entity name="account" /></fetch>');
    }
    await settle();

    for (const tab of [a, b]) {
      const sent = tab.requests.filter(request => request.request.url.includes('fetchXml='));
      expect(sent.length).toBe(1);
      expect(tab.requests.map(request => request.request.headers.get('Authorization'))).toEqual(tab.requests.map(() => `Bearer token-${tab.session.name}`));
    }
  });

  it('runs a key only in the tab on screen', async () => {
    const a = await openTab('a');
    await buildQuery(a, 1);
    const b = await openTab('b');
    await buildQuery(b, 1);
    const [textOfA, textOfB] = [queryText(a), queryText(b)];

    treeOf(b).focus();
    press('z');
    await settle();

    expect(queryText(b)).not.toBe(textOfB);
    expect(queryText(a)).toBe(textOfA);

    await show(a);
    treeOf(a).focus();
    const afterUndo = queryText(b);
    press('z');
    await settle();

    expect(queryText(a)).not.toBe(textOfA);
    expect(queryText(b)).toBe(afterUndo);
  });

  it('opens a dialog with the services of its tab and closes it with the tab', async () => {
    const a = await openTab('a');
    const b = await openTab('b');
    await show(a);

    openConnections(a);
    await settle();

    const dialog = document.querySelector('app-connections-desktop')!;
    expect(dialog.textContent).toContain('Environment a');
    expect(dialog.textContent).not.toContain('Environment b');

    let answer: boolean | undefined | 'open' = 'open';
    service(b, ErrorDialogService).showError({ title: 'Failed', message: 'In the hidden tab' }).afterClosed().subscribe(result => answer = result);
    await settle();
    await close(a);

    expect(document.querySelector('app-connections-desktop')).toBeNull();
    // Tab b is hidden, so its dialog waits
    expect(document.querySelector('app-error-dialog')).toBeNull();
    expect(answer).toBe('open');

    await show(b);

    expect(document.querySelector('app-error-dialog')).not.toBeNull();

    await close(b);

    expect(document.querySelector('app-error-dialog')).toBeNull();
    expect(answer).toBeUndefined();
  });

  it('marks a hidden tab and shows its dialogs one at a time when the tab is opened', async () => {
    const a = await openTab('a');
    await openTab('b');
    const marks: (string | null)[] = [];
    service(a, TabAttention).mark$.subscribe(mark => marks.push(mark?.reason ?? null));
    service(a, ErrorDialogService).showError({ title: 'First', message: 'One' }, { kind: 'waits', reason: 'Sign in required' });
    service(a, ErrorDialogService).showError({ title: 'Second', message: 'Two' });
    await settle();
    const titles = () => Array.from(document.querySelectorAll('app-error-dialog'), dialog => dialog.textContent);

    expect(titles()).toEqual([]);
    expect(marks.at(-1)).toBe('Query failed');

    await show(a);

    expect(titles().length).toBe(1);
    expect(titles()[0]).toContain('First');
    expect(marks.at(-1)).toBeNull();

    document.querySelector<HTMLElement>('app-error-dialog button')!.click();

    await vi.waitFor(() => {
      expect(titles().length).toBe(1);
      expect(titles()[0]).toContain('Second');
    });
  });

  it('brings a tab back with the text, history and scroll of the editor, the panel sizes, the form and the focus', async () => {
    const a = await openTab('a');
    await buildQuery(a, 20);
    const editor = editorOf(a);
    editor.focus();
    editor.dispatch({ changes: { from: editor.state.doc.length, insert: '\n<!-- not parsed -->' }, userEvent: 'input.type' });
    editor.dispatch({ selection: { anchor: 40 } });
    await settle();
    editor.scrollDOM.scrollTop = 150;
    treeOf(a).scrollTop = 90;

    const panelSizes = () => Array.from(a.element.querySelectorAll('as-split-area'), area => {
      const { width, height } = area.getBoundingClientRect();
      return `${Math.round(width)}x${Math.round(height)}`;
    });
    const sizesBeforeDrag = panelSizes();
    // The first gutter of the page is between the two upper panes, one above the other
    const gutter = a.element.querySelector<HTMLElement>('.as-split-gutter')!;
    const { x, y } = gutter.getBoundingClientRect();
    gutter.dispatchEvent(new MouseEvent('mousedown', { button: 0, clientX: x, clientY: y, bubbles: true }));
    // The first move starts the drag, the next one resizes
    for (const distance of [20, 100]) {
      document.dispatchEvent(new MouseEvent('mousemove', { clientX: x + distance, clientY: y + distance, bubbles: true }));
    }
    document.dispatchEvent(new MouseEvent('mouseup', { clientX: x + 100, clientY: y + 100, bubbles: true }));
    // The panes slide to their new size
    await wait(500);
    await settle();

    const snapshot = () => ({
      text: editorOf(a).state.doc.toString(),
      history: undoDepth(editorOf(a).state),
      cursor: editorOf(a).state.selection.main.head,
      editorScroll: editorOf(a).scrollDOM.scrollTop,
      treeScroll: treeOf(a).scrollTop,
      panels: panelSizes(),
      form: a.element.querySelector('app-control-panel')!.textContent,
      fields: Array.from(a.element.querySelectorAll<HTMLInputElement>('app-control-panel input'), field => field.value),
      focus: document.activeElement
    });
    const before = snapshot();
    expect(before.editorScroll).toBeGreaterThan(0);
    expect(before.treeScroll).toBeGreaterThan(0);
    expect(before.panels).not.toEqual(sizesBeforeDrag);
    expect(before.history).toBeGreaterThan(0);

    const b = await openTab('b');
    expect(a.element.isConnected).toBe(false);
    expect(document.activeElement).toBe(document.body);
    await show(a);

    expect(b.element.isConnected).toBe(false);
    expect(snapshot()).toEqual(before);
  });

  it('puts the focus back on a field of the form', async () => {
    const a = await openTab('a');
    await buildQuery(a, 1);
    const alias = a.element.querySelector<HTMLInputElement>('#attribute-alias')!;
    alias.focus();

    await openTab('b');
    await show(a);

    expect(document.activeElement).toBe(alias);
    // The focus came back without opening the list of a field
    expect(document.querySelector('.cdk-overlay-container [role="listbox"]')).toBeNull();
  });

  it('closes the list of a field when its tab is hidden', async () => {
    const a = await openTab('a');
    await buildQuery(a, 1);
    const column = a.element.querySelector<HTMLInputElement>('app-control-panel input[role="combobox"]')!;
    column.focus();
    column.click();
    column.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    await settle();
    expect(document.querySelector('.cdk-overlay-container [role="listbox"]')).not.toBeNull();

    await openTab('b');

    expect(document.querySelector('.cdk-overlay-container [role="listbox"]')).toBeNull();
  });

  it('closes the menu of a tree node when its tab is hidden', async () => {
    const a = await openTab('a');
    await buildQuery(a, 1);
    const row = a.element.querySelector<HTMLElement>('.tree [role="treeitem"]')!;
    row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    await settle();
    expect(document.querySelector('.cdk-overlay-container [role="menu"]')).not.toBeNull();

    await openTab('b');

    expect(document.querySelector('.cdk-overlay-container [role="menu"]')).toBeNull();
  });

  it('closes an open select when its tab is hidden and comes back to it', async () => {
    const a = await openTab('a');
    await buildQuery(a, 0);
    a.store.dispatch(addNode(entityId(a), 'link-entity'));
    await settle();
    const trigger = a.element.querySelector<HTMLButtonElement>('app-control-panel hlm-select-trigger button')!;
    trigger.focus();
    trigger.click();
    await wait();
    await settle();
    expect(document.querySelector('.cdk-overlay-container [role="listbox"]')).not.toBeNull();

    await openTab('b');
    expect(document.querySelector('.cdk-overlay-container [role="listbox"]')).toBeNull();

    await show(a);
    expect(document.activeElement).toBe(trigger);
  });

  it('fits the page size to the table when a result that arrived in a hidden tab is shown', async () => {
    const a = await openTab('a');
    await buildQuery(a, 1);
    execute(a);
    const b = await openTab('b');
    await settle();

    expect(service(a, XmlExecutorService).getRawDataverseRawResult().value?.value?.length).toBe(ROWS.length);
    expect(resultRows(b)).toBe(0);

    await show(a);

    const container = a.element.querySelector<HTMLElement>('.table-scroll-container')!;
    const height = (selector: string) => container.querySelector(selector)!.getBoundingClientRect().height;
    const fitted = Math.max(10, Math.floor((container.clientHeight - height('tr.result-header-row')) / height('tr.result-row')));
    expect(fitted).not.toBe(25);
    expect(resultRows(a)).toBe(fitted);
    expect(app.injector.get(PageSizePreference).userPageSize).toBeNull();
  });

  it('does not move the focus of the tab on screen from a late call of a hidden one', async () => {
    const a = await openTab('a');
    await buildQuery(a, 1);
    const b = await openTab('b');
    await buildQuery(b, 1);
    await show(a);
    for (const tab of [a, b]) {
      tab.store.dispatch(select(tab.store.state.tree.id));
    }
    await settle();
    const aggregate = () => Array.from(a.element.querySelectorAll<HTMLInputElement>('app-control-panel [role="checkbox"], app-control-panel input[type="checkbox"]'));
    expect(aggregate().length).toBeGreaterThan(0);
    a.store.dispatch(setAttribute(a.store.state.tree.id, 'aggregate', 'true'));
    await settle();
    const showFirst = Array.from(a.element.querySelectorAll('button')).find(button => button.textContent!.includes('Show first'))!;

    showFirst.click();
    tabs.show(b.tab);
    b.store.dispatch(select(b.store.state.tree.children[0].children[0].id));
    treeOf(b).focus();
    await wait(300);
    await settle();

    expect(document.activeElement).toBe(treeOf(b));
  });

  it('loads the metadata of every tab again when the cache setting changes', async () => {
    const a = await openTab('a');
    const b = await openTab('b');
    await buildQuery(a, 1);
    await buildQuery(b, 1);
    const sent = () => [a, b].map(tab => tab.requests.length);
    const before = sent();

    app.injector.get(MetadataCacheSettingsService).setEnabled(false);
    await settle();

    sent().forEach((count, index) => expect(count).toBeGreaterThan(before[index]));
  });

  it('leaves no listeners, subscriptions, requests or timers after a tab is closed', async () => {
    const listeners = new Map<string, Set<unknown>>();
    for (const target of [document, window]) {
      const add = target.addEventListener.bind(target);
      const remove = target.removeEventListener.bind(target);
      const key = (type: string, options: unknown) => `${target === document ? 'document' : 'window'}:${type}:${typeof options === 'boolean' ? options : !!(options as AddEventListenerOptions)?.capture}`;
      vi.spyOn(target, 'addEventListener').mockImplementation((type: string, listener: any, options?: any) => {
        if (!listeners.has(key(type, options))) listeners.set(key(type, options), new Set());
        listeners.get(key(type, options))!.add(listener);
        add(type, listener, options);
      });
      vi.spyOn(target, 'removeEventListener').mockImplementation((type: string, listener: any, options?: any) => {
        listeners.get(key(type, options))?.delete(listener);
        remove(type, listener, options);
      });
    }
    const listening = () => Object.fromEntries([...listeners].filter(([, set]) => set.size).map(([name, set]) => [name, set.size]));

    const shared: Type<unknown>[] = [
      ThemeService, ResultValueFormatService, ResultHeaderTypeService, DuplicateAttributesService, DefaultTopService,
      SkipValidationExecuteSourceService, MetadataCacheSettingsService, ShortcutHintsService, ShortcutKeysService
    ];
    const observers = () => Object.fromEntries(shared.flatMap(type => Object.entries(app.injector.get(type) as object)
      .filter(([, value]) => value instanceof Subject)
      .map(([name, subject]) => [`${type.name}.${name}`, (subject as Subject<unknown>).observers.length])));

    // The first tab makes the shared services and what they listen to, the CDK ones on the first overlay
    const a = await openTab('a');
    openConnections(a);
    await settle();
    const before = { listening: listening(), observers: observers() };

    const b = await openTab('b');
    await buildQuery(b, 2);
    execute(b);
    await settle();
    openConnections(b);
    await settle();
    // A request that is not answered, a metadata request among them, and a hint on screen
    service(b, XmlExecutorService).executeText('<fetch><entity name="account" /></fetch>');
    service(b, BuilderCommandsService).addNode('Link Entity');
    b.store.dispatch(setAttribute(b.store.state.selectedId, 'name', 'contact'));
    await wait();
    const unanswered = b.http.match(() => true);
    const hints: (ShortcutHint | null)[] = [];
    service(b, ShortcutHintService).hint$.subscribe(hint => hints.push(hint));
    service(b, ShortcutHintService).show({ id: 'undo', keys: 'Ctrl+Z', text: 'Undo', muted: false, pane: null });

    await close(b);
    await wait(1600);

    expect(unanswered.length).toBeGreaterThan(0);
    expect(unanswered.every(request => request.cancelled)).toBe(true);
    expect(hints.length).toBe(2);
    expect(b.session.environmentChanged$.observed).toBe(false);
    expect(b.session.accountChanged$.observed).toBe(false);
    expect(observers()).toEqual(before.observers);
    expect(listening()).toEqual(before.listening);
  });

  describe('on the route of the query builder', () => {
    let page: ApplicationRef;
    let element: HTMLElement;
    let session: FakeSession;
    let component: ComponentRef<QueryTabHostComponent>;
    let closed: string[];
    let reopened: string[];
    let accounts: AccountInfo[];
    let auth: object;
    let links$: Subject<SharedLink>;

    beforeEach(async () => {
      keepTabRequestsOffTheNetwork();
      session = fakeSession('route');
      closed = [];
      reopened = [];
      const [fakeAuth, connections] = session.providers.slice(0, 2).map(provider => (provider as { useValue: object }).useValue);
      auth = fakeAuth;
      // Only the stored session has an account and an environment, a new one has nothing
      const signedIn = new Set(['route']);
      accounts = [session.account];
      Object.assign(auth, {
        closeSession: async (id: string) => { closed.push(id); },
        reopenSession: async (id: string) => { reopened.push(id); },
        getActiveAccount: async (id: string) => signedIn.has(id) ? session.account : null,
        getAccounts: async () => accounts,
        signIn: async (id: string) => {
          signedIn.add(id);
          accounts = [session.account];
          return { success: true, account: session.account };
        },
        useAccount: async (id: string) => {
          signedIn.add(id);
          return { success: true, account: session.account };
        },
        logout: async (id: string) => { signedIn.delete(id); }
      });
      Object.assign(connections, { getActive: async (id: string) => id === 'route' ? session.environment : null });
      element = document.body.appendChild(document.createElement('app-query-tab-host'));
      links$ = new Subject<SharedLink>();
      page = await createApplication({
        providers: [appConfig.providers, session.providers, { provide: SharedLinks, useValue: { links$ } }]
      });
      component = page.bootstrap(QueryTabHostComponent, element);
      await rest();
    });

    afterEach(() => {
      page.destroy();
      element.remove();
    });

    async function rest(): Promise<void> {
      await wait();
      await page.whenStable();
    }

    const strip = () => element.querySelectorAll<HTMLButtonElement>('app-tab-strip [role="tab"]');
    const labels = () => Array.from(strip(), tab => tab.querySelector('.tab-label')!.textContent!.trim());
    const selected = () => Array.from(strip(), tab => tab.getAttribute('aria-selected') === 'true');

    async function addTab(): Promise<void> {
      element.querySelector<HTMLButtonElement>('.strip-button')!.click();
      await rest();
    }

    it('opens one tab and closes it with the page', () => {
      expect(element.querySelectorAll('app-query-builder').length).toBe(1);
      expect(labels()).toEqual(['Environment route']);
      expect(document.title).toBe('Environment route - Power Explorer');

      component.destroy();

      expect(element.querySelector('app-query-builder')).toBeNull();
      expect(session.environmentChanged$.observed).toBe(false);
    });

    it('opens a shared link in the new tab and shows the builder while a default query is set (PER-356)', async () => {
      page.injector.get(DefaultQueryService).set('<fetch><entity name="account" /></fetch>');
      await addTab();
      vi.spyOn(window, 'fetch').mockResolvedValue(new Response(JSON.stringify({ data: shareRecord.data })));

      links$.next({ id: shareRecord.id, key: shareRecord.key });

      await vi.waitFor(() => expect(element.querySelector('app-query-builder')).not.toBeNull());
      await rest();
      expect(element.querySelector('app-start-screen')).toBeNull();
      expect(strip().length).toBe(2);
      expect(queryText({ store: component.instance['tabs'].list.shown!.injector.get(QueryStore) } as OpenTab))
        .toContain('Contoso &amp; Sons%');
    });

    it('adds a tab at the end and switches between the tabs by click', async () => {
      await addTab();

      expect(labels()).toEqual(['Environment route', 'New tab']);
      expect(selected()).toEqual([false, true]);
      expect(element.querySelector('app-query-builder')).toBeNull();
      expect(document.title).toBe('Power Explorer');

      strip()[0].click();
      await rest();

      expect(selected()).toEqual([true, false]);
      expect(element.querySelectorAll('app-query-builder').length).toBe(1);
      expect(element.querySelector('app-start-screen')).toBeNull();
      expect(element.querySelector('.tab-page')!.getAttribute('aria-labelledby')).toBe(strip()[0].id);
    });

    it('closes a tab with its session, shows the neighbour and keeps the focus in the strip', async () => {
      await addTab();
      await addTab();
      strip()[1].click();
      await rest();
      const ids = Array.from(strip(), tab => tab.id.slice('tab-'.length));
      strip()[1].focus();

      strip()[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true, cancelable: true }));
      await rest();

      expect(closed).toEqual([ids[1]]);
      expect(Array.from(strip(), tab => tab.id.slice('tab-'.length))).toEqual([ids[0], ids[2]]);
      expect(selected()).toEqual([false, true]);
      expect(document.activeElement).toBe(strip()[1]);
    });

    it('leaves a new tab when the last one is closed', async () => {
      const [first] = Array.from(strip(), tab => tab.id);

      element.querySelector<HTMLButtonElement>('.tab-close')!.click();
      await rest();

      expect(closed).toEqual([first.slice('tab-'.length)]);
      expect(strip().length).toBe(1);
      expect(strip()[0].id).not.toBe(first);
      expect(element.querySelector('.tab-close')).toBeNull();
    });

    async function pressKeys(key: string, shiftKey = false): Promise<void> {
      const mac = isMacPlatform();
      (document.activeElement ?? document.body).dispatchEvent(
        new KeyboardEvent('keydown', { key, shiftKey, ctrlKey: !mac, metaKey: mac, bubbles: true, cancelable: true }));
      await rest();
    }

    /**
     * The metadata requests of this page get no answer, so it says so in a dialog, and the tab keys wait for it.
     * The request goes to the network after the page starts, so the dialog can be late.
     */
    const errorDialogButton = () => vi.waitFor(() => {
      const button = document.querySelector<HTMLButtonElement>('app-error-dialog button');
      expect(button).not.toBeNull();
      return button!;
    }, { timeout: 4000 });

    async function closeErrorDialog(): Promise<void> {
      (await errorDialogButton()).click();
      await vi.waitFor(() => expect(document.querySelector('[role="dialog"]')).toBeNull());
    }

    it('leaves the tab keys alone while a dialog is open', async () => {
      await errorDialogButton();

      await pressKeys('t');

      expect(strip().length).toBe(1);
    });

    it('opens, switches and closes tabs with the keys, also from the start screen', async () => {
      await closeErrorDialog();

      await pressKeys('t');

      expect(selected()).toEqual([false, true]);
      expect(element.querySelector('app-start-screen')).not.toBeNull();

      await pressKeys('1');

      expect(selected()).toEqual([true, false]);

      await pressKeys('9');

      expect(selected()).toEqual([false, true]);

      await pressKeys('w');

      expect(labels()).toEqual(['Environment route']);
      expect(closed.length).toBe(1);
    });

    it('leaves the tab keys alone while a menu is open', async () => {
      await closeErrorDialog();
      strip()[0].click();
      await rest();

      expect(document.querySelector('[role="menu"]')).not.toBeNull();

      await pressKeys('t');

      expect(strip().length).toBe(1);
    });

    const startScreen = () => element.querySelector('app-start-screen')!;
    const startButton = (text: string) => Array.from(startScreen().querySelectorAll('button'))
      .find(candidate => candidate.textContent!.includes(text))!;

    it('starts a new tab with the signed-in accounts and focuses the first one', async () => {
      await addTab();

      const row = startButton(session.account.username!);
      expect(row.textContent).toContain('1 tab');
      expect(document.activeElement).toBe(row);
    });

    it('asks for the environment after the account', async () => {
      await addTab();

      startButton(session.account.username!).click();
      await rest();

      expect(startScreen().querySelector('h1')!.textContent).toBe('Pick an environment');
      expect(startScreen().querySelector('app-connections-desktop')).not.toBeNull();
      expect(labels()).toEqual(['Environment route', 'No environment']);
    });

    it('lists the account after the first sign-in of the start screen', async () => {
      accounts = [];
      await addTab();

      startButton('Sign in').click();
      await rest();
      startButton('Change account').click();
      await rest();

      expect(startButton(session.account.username!)).toBeDefined();
    });

    it('signs in any account after "Change account" when none is signed in', async () => {
      const expectedAccount = vi.fn(async () => ({ success: false }));
      const anyAccount = vi.fn(async () => ({ success: true, account: session.account }));
      await addTab();
      const row = startButton(session.account.username!);
      // As after a restart: the tab has its account, and nobody is signed in
      accounts = [];
      row.click();
      await rest();
      Object.assign(auth, { signIn: expectedAccount, signInWithAnotherAccount: anyAccount });

      startButton('Change account').click();
      await rest();
      expect(startScreen().textContent).not.toContain('Sign in with another account');
      startButton('Sign in').click();
      await rest();

      expect(anyAccount).toHaveBeenCalled();
      expect(expectedAccount).not.toHaveBeenCalled();
      expect(startScreen().querySelector('h1')!.textContent).toBe('Pick an environment');
    });

    it('reads the accounts again when the start screen comes back on screen', async () => {
      await addTab();
      strip()[0].click();
      await rest();

      accounts = [];
      strip()[1].click();
      await rest();

      expect(startButton(session.account.username!)).toBeUndefined();
      expect(startButton('Sign in')).toBeDefined();
    });

    it('keeps the focus on the account whose sign-in failed, and only that row stays clear while it waits', async () => {
      const other = { name: 'Other User', username: 'other@example.com', homeAccountId: 'other' };
      accounts = [session.account, other];
      let answer: (result: { success: boolean, error?: string }) => void;
      Object.assign(auth, { useAccount: () => new Promise(resolve => answer = resolve) });
      await addTab();
      const first = startButton(session.account.username!);
      const pressed = startButton(other.username);

      pressed.focus();
      pressed.click();
      await rest();

      expect(getComputedStyle(pressed).opacity).toBe('1');
      expect(getComputedStyle(first).opacity).toBe('0.5');

      answer!({ success: false, error: 'Refused' });
      await rest();

      expect(startScreen().textContent).toContain('Sign-in was not completed. Refused');
      expect(document.activeElement).toBe(pressed);
    });

    it('opens the query builder without an environment', async () => {
      await addTab();

      startButton('Continue without an environment').click();
      await rest();

      expect(element.querySelector('app-start-screen')).toBeNull();
      expect(element.querySelector('app-query-builder')).not.toBeNull();
      expect(labels()).toEqual(['Environment route', 'No environment']);
    });

    describe('reopening a closed tab (PER-293)', () => {
      const openTabs = () => component.instance['tabs'].list.tabs;
      const tabIds = () => Array.from(strip(), tab => tab.id.slice('tab-'.length));
      const queryOf = (index: number) => render(openTabs()[index].injector.get(QueryStore).state.tree).text;
      const treeOf = (index: number) => openTabs()[index].element.querySelector('[data-tree]');

      async function addQueryTab(entity: string): Promise<void> {
        await addTab();
        startButton('Continue without an environment').click();
        await rest();
        const store = openTabs().at(-1)!.injector.get(QueryStore);
        store.dispatch(setAttribute(store.state.tree.children[0].id, 'name', entity));
        await rest();
      }

      async function closeAt(index: number): Promise<void> {
        element.querySelectorAll<HTMLButtonElement>('.tab-close')[index].click();
        await rest();
      }

      async function reopenFromMenu(): Promise<void> {
        element.querySelector<HTMLButtonElement>('[aria-label="Application menu"]')!.click();
        await rest();
        Array.from(document.querySelectorAll<HTMLElement>('[role="menuitem"]'))
          .find(item => item.textContent!.includes('Reopen closed tab'))!.click();
        await rest();
      }

      beforeEach(async () => {
        // The metadata requests of the first tab get no answer
        await closeErrorDialog();
      });

      it('brings it back to its place with its query, the focus in the tree', async () => {
        const announce = vi.spyOn(page.injector.get(LiveAnnouncer), 'announce');
        await addQueryTab('account');
        await addQueryTab('contact');
        const ids = tabIds();
        strip()[1].click();
        await rest();
        await closeAt(1);

        await pressKeys('T', true);

        expect(tabIds()).toEqual(ids);
        expect(selected()).toEqual([false, true, false]);
        expect(queryOf(1)).toContain('name="account"');
        expect(reopened).toEqual([ids[1]]);
        expect(document.activeElement).toBe(treeOf(1));
        expect(announce).toHaveBeenCalledWith('Reopened No environment', 'polite');
      });

      it('brings several back in the reverse order, also when asked twice at once', async () => {
        await addQueryTab('account');
        await addQueryTab('contact');
        const ids = tabIds();
        await closeAt(1);
        await closeAt(1);

        void component.instance.reopen('page');
        void component.instance.reopen('page');
        await rest();

        expect(tabIds()).toEqual(ids);
        expect(queryOf(1)).toContain('name="account"');
        expect(queryOf(2)).toContain('name="contact"');
      });

      it('puts the focus on the tab when it was asked for in the menu', async () => {
        await addQueryTab('account');
        await closeAt(1);

        await reopenFromMenu();

        expect(selected()).toEqual([false, true]);
        expect(document.activeElement).toBe(strip()[1]);
      });

      it('does not remember an empty tab', async () => {
        await addTab();
        await closeAt(1);

        await pressKeys('T', true);

        expect(strip().length).toBe(1);
        expect(reopened).toEqual([]);
      });

      it('takes the place of the empty tab that the last closed one left', async () => {
        const [first] = tabIds();
        await closeAt(0);
        expect(labels()).toEqual(['New tab']);
        const [blank] = tabIds();

        await component.instance.reopen('page');
        await rest();

        expect(tabIds()).toEqual([first]);
        expect(labels()).toEqual(['Environment route']);
        expect(closed).toEqual([first, blank]);
      });

      it('brings the query back also when the session cannot be restored', async () => {
        const error = vi.spyOn(console, 'error').mockImplementation(() => {});
        Object.assign(auth, { reopenSession: async () => { throw new Error('No store'); } });
        await addQueryTab('account');
        await closeAt(1);

        await component.instance.reopen('page');
        await rest();

        expect(queryOf(1)).toContain('name="account"');
        expect(error).toHaveBeenCalledWith('Could not reopen the session:', 'No store');
      });
    });

    it('keeps the query of a tab that signs out and comes back', async () => {
      const builder = element.querySelector('app-query-builder')!;
      strip()[0].click();
      await rest();

      Array.from(document.querySelectorAll<HTMLElement>('[role="menuitem"]'))
        .find(item => item.textContent!.includes('Sign out of this tab'))!.click();
      await rest();

      expect(startScreen()).not.toBeNull();
      expect(builder.isConnected).toBe(true);
      expect((builder as HTMLElement).hidden).toBe(true);
      expect(labels()).toEqual(['New tab']);
      expect(element.querySelector('.tab-close')).not.toBeNull();

      startButton('Continue without an environment').click();
      await rest();

      expect(element.querySelector('app-query-builder')).toBe(builder);
      expect((builder as HTMLElement).hidden).toBe(false);
    });

    it('opens the menu of the session on the active tab', async () => {
      strip()[0].click();
      await rest();

      const menu = document.querySelector('.cdk-overlay-container [role="menu"]')!;
      expect(menu.textContent).toContain(session.environment.url);
      expect(menu.textContent).toContain(session.account.username);
      expect(Array.from(menu.querySelectorAll('[role="menuitem"]'), item => item.textContent!.trim()))
        .toEqual(['Change environment…', 'Reload metadata', 'Filter lists…Ctrl+L', 'Sign out of this tab']);
    });
  });

  describe('after a restart', () => {
    let page: ApplicationRef;
    let element: HTMLElement;
    let component: ComponentRef<QueryTabHostComponent>;
    let session: FakeSession;
    /** The sessions that have the account, and those that have the environment */
    let withAccount: Set<string>;
    let withEnvironment: Set<string>;
    let expired: boolean;
    let signInCompleted$: Subject<string>;

    beforeEach(() => {
      keepTabRequestsOffTheNetwork();
      session = fakeSession('route');
      withAccount = new Set(['route']);
      withEnvironment = new Set(['route']);
      expired = false;
      signInCompleted$ = new Subject<string>();
      const [auth, connections] = session.providers.slice(0, 2).map(provider => (provider as { useValue: object }).useValue);
      Object.assign(auth, {
        startSession: async (ids: string[]) => ids.length ? ids : ['route'],
        closeSession: async () => { },
        getActiveAccount: async (id: string) => withAccount.has(id) ? session.account : null,
        getAccounts: async () => [session.account],
        getToken: async () => expired
          ? { success: false, loginRequired: true }
          : { success: true, accessToken: 'token' },
        login: async (id: string) => {
          expired = false;
          withAccount.forEach(other => other !== id && signInCompleted$.next(other));
          return { success: true, account: session.account };
        },
        signInCompleted$
      });
      Object.assign(connections, { getActive: async (id: string) => withEnvironment.has(id) ? session.environment : null });
    });

    afterEach(() => stop());

    async function rest(): Promise<void> {
      await wait(60);
      await page.whenStable();
    }

    async function start(): Promise<void> {
      element = document.body.appendChild(document.createElement('app-query-tab-host'));
      element.style.cssText = 'display: block; height: 800px';
      page = await createApplication({ providers: [appConfig.providers, session.providers] });
      component = page.bootstrap(QueryTabHostComponent, element);
      await rest();
    }

    function stop(): void {
      if (element.isConnected) {
        // As a closing window does it
        window.dispatchEvent(new Event('pagehide'));
        page.destroy();
        element.remove();
      }
    }

    async function restart(): Promise<void> {
      stop();
      await start();
    }

    const openTabs = () => component.instance['tabs'].list.tabs;
    const inTab = <T>(index: number, type: Type<T>) => openTabs()[index].injector.get(type);
    const strip = () => element.querySelectorAll<HTMLButtonElement>('app-tab-strip [role="tab"]');
    const selected = () => Array.from(strip(), tab => tab.getAttribute('aria-selected') === 'true');
    const dots = () => Array.from(strip(), tab => tab.querySelector('.tab-dot')?.getAttribute('data-kind') ?? null);
    const bar = () => element.querySelector('app-sign-in-bar');
    const entityOf = (index: number) => queryText({ store: inTab(index, QueryStore) } as OpenTab);
    const editorIn = (index: number) =>
      EditorView.findFromDOM(openTabs()[index].element.querySelector<HTMLElement>('.cm-editor')!)!;
    const signInDialog = () => Array.from(document.querySelectorAll('[role="dialog"]'))
      .find(dialog => dialog.textContent!.includes('Sign in required'));

    async function select(index: number): Promise<void> {
      strip()[index].click();
      await rest();
    }

    function name(index: number, entity: string): void {
      const store = inTab(index, QueryStore);
      store.dispatch(setAttribute(store.state.tree.children[0].id, 'name', entity));
    }

    async function addBuilderTab(): Promise<void> {
      element.querySelector<HTMLButtonElement>('.strip-button')!.click();
      await rest();
      Array.from(element.querySelectorAll<HTMLButtonElement>('app-start-screen button'))
        .find(button => button.textContent!.includes('Continue without an environment'))!.click();
      await rest();
    }

    async function openTwoQueries(): Promise<void> {
      await start();
      name(0, 'account');
      await addBuilderTab();
      name(1, 'contact');
      await rest();
    }

    it('brings the tabs back with their queries, the one that was on screen shown', async () => {
      await openTwoQueries();
      await select(0);

      await restart();

      expect(selected()).toEqual([true, false]);
      expect(entityOf(0)).toContain('name="account"');
      expect(entityOf(1)).toContain('name="contact"');
      expect(inTab(0, QueryStore).canUndo).toBe(false);
      expect(inTab(1, QueryStore).canUndo).toBe(false);
      // The hidden tab has no page yet
      expect(document.querySelectorAll('app-query-builder').length).toBe(1);
    });

    it.each([
      ['at once', false],
      ['after its session was read', true]
    ])('shows a reopened tab after a restart %s (PER-365)', async (_, read) => {
      const auth = (session.providers[0] as { useValue: object }).useValue;
      Object.assign(auth, { reopenSession: async () => { } });
      await openTwoQueries();
      element.querySelectorAll<HTMLButtonElement>('.tab-close')[1].click();
      await rest();

      await component.instance.reopen('page');
      if (read) await rest();
      await restart();

      expect(selected()).toEqual([false, true]);
      expect(entityOf(1)).toContain('name="contact"');
    });

    it('keeps a tab that was not opened through another restart', async () => {
      await openTwoQueries();
      await select(0);

      await restart();
      await restart();
      await select(1);

      expect(entityOf(1)).toContain('name="contact"');
      expect(openTabs()[1].element.querySelector('app-query-builder')).not.toBeNull();
    });

    it('does not bring back a closed tab', async () => {
      await openTwoQueries();

      element.querySelectorAll<HTMLButtonElement>('.tab-close')[1].click();
      await wait(400);
      await restart();

      expect(strip().length).toBe(1);
      expect(entityOf(0)).toContain('name="account"');
    });

    it('keeps the text of the editor that was not parsed, also in a tab that was not opened again', async () => {
      await openTwoQueries();
      await select(0);
      const editor = editorIn(0);
      editor.dispatch({ changes: { from: editor.state.doc.length, insert: '\n<!-- not parsed' }, userEvent: 'input.type' });
      await select(1);

      await restart();
      await restart();
      await select(0);

      expect(editorIn(0).state.doc.toString()).toContain('<!-- not parsed');
      expect(entityOf(0)).toContain('name="account"');
      expect(inTab(0, UnparsedEditsService).hasEdits).toBe(true);
    });

    it('keeps a tab without an environment on the screen it had', async () => {
      await openTwoQueries();

      await restart();

      expect(selected()).toEqual([false, true]);
      expect(element.querySelector('app-start-screen')).toBeNull();
      expect(entityOf(1)).toContain('name="contact"');
      expect(bar()).toBeNull();
    });

    it('starts with the other tabs when a saved one cannot be read', async () => {
      await openTwoQueries();
      stop();
      const [first] = Object.keys(localStorage).filter(key => key.startsWith(SAVED_TAB_PREFIX))
        .filter(key => key.endsWith('route'));
      localStorage.setItem(first, '{"xml":');

      await start();

      expect(strip().length).toBe(1);
      expect(entityOf(0)).toContain('name="contact"');
    });

    it('says in a bar that the sign-in expired and asks only when the user runs the query', async () => {
      await start();
      name(0, 'account');
      await rest();
      expired = true;

      await restart();

      expect(bar()!.textContent).toContain('Sign in to continue with Environment route');
      expect(bar()!.textContent).toContain('route@example.com');
      expect(signInDialog()).toBeUndefined();

      inTab(0, QueryActionsService).get('execute')!.run();
      await rest();

      expect(signInDialog()).toBeDefined();
    });

    it('marks the hidden tabs that need the sign-in, and one sign-in clears all of them', async () => {
      await openTwoQueries();
      const second = openTabs()[1].id;
      withAccount.add(second);
      withEnvironment.add(second);
      await select(0);
      expired = true;

      await restart();

      expect(dots()).toEqual([null, 'waits']);
      await select(1);
      await select(0);
      expect(dots()).toEqual([null, 'waits']);

      bar()!.querySelector('button')!.click();
      await rest();

      expect(bar()).toBeNull();
      // A dot of another kind may be there: the metadata of this page gets no answer
      expect(dots()).not.toContain('waits');
      expect(inTab(1, SignInState).isNeeded).toBe(false);
    });

    /** Presses the button of the bar with the keys in mind, and holds the sign-in until the test answers it */
    async function pressSignIn(): Promise<{ button: HTMLButtonElement, answer: (success: boolean) => Promise<void> }> {
      let resolve: (result: object) => void;
      const auth = (session.providers[0] as { useValue: object }).useValue;
      Object.assign(auth, { login: () => new Promise(done => resolve = done) });
      await start();
      name(0, 'account');
      await rest();
      expired = true;
      await restart();

      const button = bar()!.querySelector('button')!;
      button.focus();
      button.click();
      await rest();

      return {
        button,
        answer: async success => {
          expired = !success;
          resolve(success ? { success, account: session.account } : { success, error: 'Refused' });
          await rest();
          if (success) {
            await closeMetadataError();
          }
        }
      };
    }

    const tree = () => openTabs()[0].element.querySelector<HTMLElement>('[data-tree]');

    /** The metadata of this page gets no answer: the dialog that says so holds the focus until it is closed */
    async function closeMetadataError(): Promise<void> {
      const close = await vi.waitFor(() => {
        const button = document.querySelector<HTMLButtonElement>('app-error-dialog button');
        expect(button).not.toBeNull();
        return button!;
      }, { timeout: 4000 });
      close.click();
      await vi.waitFor(() => expect(document.querySelector('[role="dialog"]')).toBeNull());
      await rest();
    }

    it('gives the focus back to the button of the bar after a sign-in that failed', async () => {
      const { button, answer } = await pressSignIn();

      await answer(false);

      expect(bar()!.textContent).toContain('Refused');
      expect(document.activeElement).toBe(button);
    });

    it('moves the focus to the query tree after a sign-in from the bar', async () => {
      const { answer } = await pressSignIn();

      await answer(true);

      expect(bar()).toBeNull();
      expect(document.activeElement).toBe(tree());
    });

    for (const success of [true, false]) {
      it(`leaves the focus where the user moved it while a sign-in that ${success ? 'succeeds' : 'fails'} was running`, async () => {
        const { answer } = await pressSignIn();
        const elsewhere = element.querySelector<HTMLElement>('.strip-button')!;
        elsewhere.focus();

        await answer(success);

        expect(document.activeElement).toBe(elsewhere);
      });
    }
  });
});
