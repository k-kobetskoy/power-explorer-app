import { LiveAnnouncer } from '@angular/cdk/a11y';
import { TestBed } from '@angular/core/testing';
import { HlmDialogService } from '@spartan-ng/helm/dialog';
import { Subject, firstValueFrom, of } from 'rxjs';
import { AuthProvider } from 'src/app/platform/auth-provider';
import { DEFAULT_QUERY_STORAGE_KEY, DefaultQueryService } from 'src/app/services/default-query.service';
import { FileService, UnreadableFileError } from 'src/app/services/file.service';
import { NotificationService } from 'src/app/services/notification.service';
import { SESSION_ID } from 'src/app/services/session-id';
import { SessionStore } from 'src/app/services/session-store';
import { sessionOf } from 'src/app/services/session-store.testing';
import { TabCommands } from '../../../tabs/tab-commands';
import { parse } from '../core/parse';
import { render } from '../core/render';
import { BuilderCommandsService } from '../services/builder-commands.service';
import { EditorTextService } from '../services/editor-text.service';
import { QueryLoaderService } from '../services/query-loader.service';
import { UnparsedEditsService } from '../services/unparsed-edits.service';
import { SharedForState } from '../share-link/shared-for';
import { newNodeId } from '../store/node-id';
import { QueryStore } from '../store/query-store';
import { SavedQueriesService } from './saved-queries.service';
import { SavedQueryLinkState } from './saved-query-link';
import { SavedQueryStorage, StorageFullError } from './saved-query-storage';
import { CONTOSO, FABRIKAM, deleteSavedQueries } from './saved-query-testing';
import { exportText } from './saved-query-transfer';

describe('SavedQueriesService (PER-349)', () => {
  const environment = { url: CONTOSO.url, apiUrl: CONTOSO.url, friendlyName: CONTOSO.name, urlName: 'contoso' };
  const layout = '<fetch><entity name="contact"><attribute name="fullname"/></entity></fetch>';
  const other = '<fetch><entity name="account"><attribute name="name"/></entity></fetch>';

  let service: SavedQueriesService;
  let storage: SavedQueryStorage;
  let store: QueryStore;
  let link: SavedQueryLinkState;
  let session: SessionStore;
  let unparsed: {
    hasEdits: boolean, hasEdits$: Subject<boolean>, showXmlTab$: Subject<void>, focusTree$: Subject<void>,
    showUnreadText: ReturnType<typeof vi.fn>
  };
  let notifications: Record<'showSuccess' | 'showError' | 'showWarning', ReturnType<typeof vi.fn>>;
  let dialogResult: unknown;
  let openDialog: ReturnType<typeof vi.fn>;
  let files: { pickTextFile: ReturnType<typeof vi.fn>, save: ReturnType<typeof vi.fn> };
  let authProvider: { copySession: ReturnType<typeof vi.fn>, closeSession: ReturnType<typeof vi.fn> };
  let tabs: { openConnected: ReturnType<typeof vi.fn>, openUnconnected: ReturnType<typeof vi.fn> };

  const put = (xml: string) => {
    const result = parse(xml, { newId: newNodeId });
    if ('errors' in result) throw new Error('The text of the test does not parse');
    store.restore(result.tree);
  };
  const text = () => render(store.state.tree).text;
  const status = async () => {
    // The status is read from the storage, which answers later
    await storage.list();
    return firstValueFrom(service.status$);
  };
  const openSaved = async (xml: string, name = 'Contacts') => {
    const query = await storage.create({ name, folder: 'Sales', environment: CONTOSO, xml });
    TestBed.inject(QueryLoaderService).load({ name, xml, link: query }, false);
    return query;
  };

  beforeEach(async () => {
    await deleteSavedQueries();
    session = sessionOf(environment);
    unparsed = {
      hasEdits: false, hasEdits$: new Subject(), showXmlTab$: new Subject(), focusTree$: new Subject(), showUnreadText: vi.fn()
    };
    // The status combines this stream, so it has a value from the start
    Object.assign(unparsed, { hasEdits$: of(false) });
    notifications = { showSuccess: vi.fn(), showError: vi.fn(), showWarning: vi.fn() };
    dialogResult = undefined;
    openDialog = vi.fn(() => ({ closed$: of(dialogResult) }));
    files = { pickTextFile: vi.fn(async () => null), save: vi.fn() };
    authProvider = { copySession: vi.fn(async () => { }), closeSession: vi.fn(async () => { }) };
    tabs = { openConnected: vi.fn(), openUnconnected: vi.fn() };

    TestBed.configureTestingModule({
      providers: [
        SavedQueriesService,
        QueryLoaderService,
        SavedQueryLinkState,
        QueryStore,
        EditorTextService,
        { provide: SessionStore, useValue: session },
        { provide: UnparsedEditsService, useValue: unparsed },
        { provide: BuilderCommandsService, useValue: { leaveFormField: vi.fn(() => null) } },
        { provide: NotificationService, useValue: notifications },
        { provide: LiveAnnouncer, useValue: { announce: vi.fn(async () => { }) } },
        { provide: HlmDialogService, useValue: { open: openDialog } },
        { provide: FileService, useValue: files },
        { provide: AuthProvider, useValue: authProvider },
        { provide: SESSION_ID, useValue: 'source' },
        SharedForState
      ]
    });
    TestBed.inject(TabCommands).actions = tabs as unknown as TabCommands['actions'];
    service = TestBed.inject(SavedQueriesService);
    storage = TestBed.inject(SavedQueryStorage);
    store = TestBed.inject(QueryStore);
    link = TestBed.inject(SavedQueryLinkState);
  });

  describe('with a default query (PER-356)', () => {
    beforeEach(() => {
      TestBed.inject(DefaultQueryService).set(other);
      put(other);
    });

    afterEach(() => localStorage.removeItem(DEFAULT_QUERY_STORAGE_KEY));

    it('has a query to save in a tab that was not touched', () => {
      expect(service.isEmpty).toBe(false);
    });

    it('opens a file into the tab that was not touched', async () => {
      files.pickTextFile.mockResolvedValue({ name: 'mine.xml', text: layout });

      await service.openXmlFile();

      expect(text()).toContain('<entity name="contact">');
      expect(tabs.openConnected).not.toHaveBeenCalled();
    });
  });

  it('opens a shared query into an empty tab and keeps the environment it is for (PER-359)', async () => {
    const sharedFor = TestBed.inject(SharedForState);
    const offer = () => firstValueFrom(sharedFor.offer$);

    await service.openShared(layout, { url: FABRIKAM.url, apiUrl: FABRIKAM.url, urlName: 'fabrikam' });

    expect(store.isUntouched).toBe(false);
    expect(service.textToShare()).toBe(text());
    expect(await offer()).toEqual({ host: new URL(FABRIKAM.url).host, connected: true });
    expect(tabs.openConnected).not.toHaveBeenCalled();
  });

  it('forgets that environment once the tab is connected to it, or the query is saved (PER-359)', async () => {
    const sharedFor = TestBed.inject(SharedForState);
    const offer = () => firstValueFrom(sharedFor.offer$);
    const fabrikam = { url: FABRIKAM.url, apiUrl: FABRIKAM.url, urlName: 'fabrikam' };

    await service.openShared(layout, fabrikam);
    session.setEnvironment({ ...fabrikam, friendlyName: FABRIKAM.name });
    expect(await offer()).toBeNull();

    session.setEnvironment(environment);
    expect(await offer()).toBeNull();

    sharedFor.set(fabrikam);
    link.set({ id: 'saved', revision: 1 });
    expect(await offer()).toBeNull();
  });

  it('shows no environment row for a query of the environment of the tab (PER-359)', async () => {
    await service.openShared(layout, { url: CONTOSO.url, apiUrl: CONTOSO.url, urlName: 'contoso' });

    expect(await firstValueFrom(TestBed.inject(SharedForState).offer$)).toBeNull();
  });

  it('shows no change right after a query is opened, whatever the layout of its text, and shows one after an edit', async () => {
    await openSaved(layout);

    expect(await status()).toEqual({ folder: 'Sales', name: 'Contacts', unsaved: false, otherEnvironment: null });

    put(other);
    expect((await status())!.unsaved).toBe(true);
  });

  it('compares the texts while the editor has edits that are not parsed', async () => {
    await openSaved(layout);
    const editor = TestBed.inject(EditorTextService);

    unparsed.hasEdits = true;
    editor.publish(layout);
    expect((await status())!.unsaved).toBe(false);

    editor.publish('<fetch');
    expect((await status())!.unsaved).toBe(true);
  });

  it('names the other environment of a query', async () => {
    await openSaved(layout);
    session.setEnvironment({ ...environment, apiUrl: FABRIKAM.url, friendlyName: FABRIKAM.name });

    expect((await status())!.otherEnvironment).toEqual({
      name: CONTOSO.name, description: 'Saved for Contoso Dev. This tab is connected to Fabrikam.'
    });
  });

  it('has no status once the query is deleted, and the tab keeps its link for Undo', async () => {
    const query = await openSaved(layout);

    await storage.remove([query.id]);

    expect(await status()).toBeNull();
    expect(link.link?.id).toBe(query.id);
  });

  it('saves into the query of the tab and says so', async () => {
    const query = await openSaved(layout);
    put(other);

    await service.save();

    expect((await storage.list())[0]).toMatchObject({ id: query.id, revision: 2, xml: text() });
    expect(link.link).toEqual({ id: query.id, revision: 2 });
    expect(notifications.showSuccess).toHaveBeenCalledWith('Saved “Contacts”.');
    expect(openDialog).not.toHaveBeenCalled();
  });

  it('asks when another tab saved the query meanwhile, and Cancel writes nothing', async () => {
    const query = await openSaved(layout);
    await storage.update(query.id, 1, '<fetch />');
    put(other);

    await service.save();

    expect(openDialog).toHaveBeenCalledOnce();
    expect((await storage.list())[0]).toMatchObject({ revision: 2, xml: '<fetch />' });
  });

  it('replaces the newer text when the user says so', async () => {
    const query = await openSaved(layout);
    await storage.update(query.id, 1, '<fetch />');
    put(other);
    dialogResult = 'replace';

    await service.save();

    expect((await storage.list())[0]).toMatchObject({ revision: 3, xml: text() });
  });

  it('offers to save to a file when there is no free space', async () => {
    await openSaved(layout);
    put(other);
    vi.spyOn(storage, 'update').mockRejectedValue(new StorageFullError());

    await service.save();

    expect(notifications.showError).toHaveBeenCalledWith(
      '“Contacts” was not saved: there is no free space.', 'Save to file', 10000, expect.any(Function));
    notifications.showError.mock.calls[0][3]();
    await vi.waitFor(() => expect(files.save).toHaveBeenCalledWith('Contacts.xml', text(), 'application/xml'));
  });

  it('asks for a name for a new query, offering the name of the view it was read from', async () => {
    TestBed.inject(QueryLoaderService).load({ name: 'Active contacts', xml: layout }, false);
    dialogResult = { id: 'new', revision: 1 };

    await service.save();

    expect(openDialog.mock.calls[0][1].context).toMatchObject(
      { title: 'Save query', name: 'Active contacts', folder: '', environment: CONTOSO, xml: text() });
    expect(link.link).toEqual({ id: 'new', revision: 1 });
  });

  it('saves nothing while the tab holds no query', async () => {
    await service.save();
    await service.saveToFile();

    expect(openDialog).not.toHaveBeenCalled();
    expect(files.save).not.toHaveBeenCalled();
  });

  it('writes a file named after the table of a query without a name', async () => {
    put(layout);

    await service.saveToFile();

    expect(files.save).toHaveBeenCalledWith('contact.xml', text(), 'application/xml');
  });

  it('opens a file into an empty tab, and into a new one when the tab has a query', async () => {
    files.pickTextFile.mockResolvedValue({ name: 'Contacts.xml', text: layout });

    await service.openXmlFile();

    expect(store.isUntouched).toBe(false);
    expect(authProvider.copySession).not.toHaveBeenCalled();
    expect(link.link).toBeNull();

    await service.openXmlFile();

    const [source, copy] = authProvider.copySession.mock.calls[0];
    expect(source).toBe('source');
    expect(tabs.openConnected).toHaveBeenCalledWith(copy, { account: null, environment }, expect.any(Function));
  });

  it('opens a new tab without a connection from a tab that has none', async () => {
    session.setEnvironment(null);
    put(other);
    files.pickTextFile.mockResolvedValue({ name: 'Contacts.xml', text: layout });

    await service.openXmlFile();

    expect(tabs.openUnconnected).toHaveBeenCalledWith(expect.any(Function));
    expect(authProvider.copySession).not.toHaveBeenCalled();
  });

  it('says that a picked file could not be read', async () => {
    files.pickTextFile.mockRejectedValue(new UnreadableFileError('x.xml'));

    await service.openXmlFile();

    expect(notifications.showError).toHaveBeenCalledWith('“x.xml” could not be read.');
    expect(store.isUntouched).toBe(true);
  });

  it('opens no export file and no file without a query', async () => {
    files.pickTextFile.mockResolvedValue({ name: 'list.xml', text: exportText([]) });
    await service.openXmlFile();
    files.pickTextFile.mockResolvedValue({ name: 'x.txt', text: '<fetching />' });
    await service.openXmlFile();

    expect(notifications.showError.mock.calls).toEqual([
      ['This is an export of saved queries. Import it in Saved queries.'],
      ['“x.txt” has no FetchXML query.']
    ]);
    expect(store.isUntouched).toBe(true);
  });
});
