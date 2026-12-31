import { LiveAnnouncer } from '@angular/cdk/a11y';
import { TestBed } from '@angular/core/testing';
import { HlmDialogService } from '@spartan-ng/helm/dialog';
import { Subject } from 'rxjs';
import { EnvironmentModel } from 'src/app/models/environment-model';
import { NotificationService } from 'src/app/services/notification.service';
import { SessionStore } from 'src/app/services/session-store';
import { sessionOf } from 'src/app/services/session-store.testing';
import { TabCommands } from '../../../tabs/tab-commands';
import { BuilderCommandsService } from '../services/builder-commands.service';
import { SavedQueryLinkState } from '../saved-queries/saved-query-link';
import { QueryLoaderService } from '../services/query-loader.service';
import { queryText } from '../services/query-model-testing';
import { testQuery } from '../services/query-testing';
import { UnparsedEditsService } from '../services/unparsed-edits.service';
import { QueryStore } from '../store/query-store';
import { OpenViewResult } from './open-view-dialog.component';
import { OpenViewService } from './open-view.service';

describe('OpenViewService (PER-348)', () => {
  const environment: EnvironmentModel = {
    url: 'https://dev.crm.dynamics.com', apiUrl: 'https://dev.crm.dynamics.com', friendlyName: 'Dev', urlName: 'dev'
  };
  const xml = '<fetch>\r\n  <entity name="contact">\r\n    <attribute name="fullname" />\r\n  </entity>\r\n</fetch>';

  let session: SessionStore;
  let unparsed: {
    hasEdits: boolean, showXmlTab$: Subject<void>, focusTree$: Subject<void>, showUnreadText: ReturnType<typeof vi.fn>,
    run: (action: () => void) => void
  };
  let notifications: { showError: ReturnType<typeof vi.fn>, showWarning: ReturnType<typeof vi.fn> };
  let announce: ReturnType<typeof vi.fn>;
  let closed$: Subject<OpenViewResult | undefined>;
  let openDialog: ReturnType<typeof vi.fn>;
  let service: OpenViewService;

  const inNewTab = () => openDialog.mock.calls.at(-1)![1].context.inNewTab;

  beforeEach(() => {
    session = sessionOf(environment);
    unparsed = { hasEdits: false, showXmlTab$: new Subject(), focusTree$: new Subject(), showUnreadText: vi.fn(), run: action => action() };
    notifications = { showError: vi.fn(), showWarning: vi.fn() };
    announce = vi.fn(async () => { });
    closed$ = new Subject();
    openDialog = vi.fn(() => ({ closed$ }));

    TestBed.configureTestingModule({
      providers: [
        OpenViewService,
        QueryLoaderService,
        SavedQueryLinkState,
        QueryStore,
        { provide: SessionStore, useValue: session },
        { provide: UnparsedEditsService, useValue: unparsed },
        { provide: BuilderCommandsService, useValue: { leaveFormField: vi.fn() } },
        { provide: NotificationService, useValue: notifications },
        { provide: LiveAnnouncer, useValue: { announce } },
        { provide: HlmDialogService, useValue: { open: openDialog } }
      ]
    });
    service = TestBed.inject(OpenViewService);
  });

  it('opens a view in this tab only when the tab is connected and holds nothing', () => {
    const opensInNewTab = () => {
      service.open();
      const answer = inNewTab();
      closed$.next(undefined);
      closed$ = new Subject();
      return answer;
    };

    expect(opensInNewTab()).toBe(false);

    unparsed.hasEdits = true;
    expect(opensInNewTab()).toBe(true);
    unparsed.hasEdits = false;

    session.setEnvironment(null);
    expect(opensInNewTab()).toBe(true);
    session.setEnvironment(environment);

    testQuery().root.children[0].setAttribute('name', 'account');
    expect(opensInNewTab()).toBe(true);
  });

  it('opens one dialog at a time', () => {
    service.open();
    service.open();

    expect(openDialog).toHaveBeenCalledTimes(1);
  });

  it('puts the query of the view into an untouched tab, with nothing to undo', () => {
    service.open();
    closed$.next({ name: 'My contacts', xml });

    expect(queryText()).toContain('<attribute name="fullname"');
    expect(TestBed.inject(QueryStore).canUndo).toBe(false);
    expect(notifications.showWarning).not.toHaveBeenCalled();
    expect(announce).toHaveBeenCalledWith('Opened My contacts', 'polite');
  });

  it('keeps an attribute it does not know, as a restored tab does', () => {
    service.load({ name: 'Odd', xml: '<fetch><entity name="account" made-up="1" /></fetch>' }, false);

    expect(notifications.showError).not.toHaveBeenCalled();
    expect(queryText()).toContain('made-up="1"');
  });

  it('warns when a part of the text is dropped', () => {
    service.load({ name: 'Odd', xml: '<fetch><entity name="account">stray</entity></fetch>' }, false);

    expect(notifications.showWarning).toHaveBeenCalledWith(expect.stringMatching(/^Opened with a warning\. /));
  });

  it('says that a view holds a placeholder for the search text', () => {
    service.load({
      name: 'Quick Find',
      xml: '<fetch><entity name="account"><filter><condition attribute="name" operator="like" value="{0}" /></filter></entity></fetch>'
    }, false);

    expect(notifications.showWarning).toHaveBeenCalledWith('This view has {0} in place of the search text.');
  });

  it('gives a query it cannot read to the editor, with the line of the error', () => {
    service.load({ name: 'Broken', xml: '<fetch>\r\n  <entity name="account">\r\n    <filter>\r\n  </entity>\r\n</fetch>' }, false);

    const [text, position] = unparsed.showUnreadText.mock.calls[0];
    expect(text).not.toContain('\r');
    expect(position).toBeGreaterThan(0);
    expect(notifications.showError).toHaveBeenCalledWith(expect.stringMatching(/^Could not read the query of “Broken”\. Line \d+: /));
    expect(TestBed.inject(QueryStore).isUntouched).toBe(true);
    expect(announce).not.toHaveBeenCalled();
  });

  it('hands a view for a new tab to the host, with the connection of this tab', () => {
    const openConnected = vi.fn();
    const changeEnvironment = vi.fn();
    TestBed.inject(TabCommands).actions = { openConnected, changeEnvironment } as unknown as TabCommands['actions'];

    service.open();
    closed$.next({ name: 'My contacts', xml, sessionId: 'copy' });

    expect(openConnected).toHaveBeenCalledWith('copy', { account: null, environment }, expect.any(Function));
    expect(TestBed.inject(QueryStore).isUntouched).toBe(true);
    expect(changeEnvironment).not.toHaveBeenCalled();
  });

  it('opens the environments when the user asks for them', () => {
    const changeEnvironment = vi.fn();
    TestBed.inject(TabCommands).actions = { changeEnvironment } as unknown as TabCommands['actions'];

    service.open();
    closed$.next('choose-environment');

    expect(changeEnvironment).toHaveBeenCalled();
  });
});
