import { DIALOG_DATA } from '@angular/cdk/dialog';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { BrnDialogRef } from '@spartan-ng/brain/dialog';
import { BehaviorSubject, NEVER, Observable, Subject, of, throwError } from 'rxjs';
import { EnvironmentModel } from 'src/app/models/environment-model';
import { RequestNotSentError } from 'src/app/models/request-not-sent-error';
import { AuthProvider, LoginResult } from 'src/app/platform/auth-provider';
import { SESSION_ID } from 'src/app/services/session-id';
import { SessionStore } from 'src/app/services/session-store';
import { sessionOf } from 'src/app/services/session-store.testing';
import { SessionService } from 'src/app/services/session.service';
import { EntityEntityService } from '../services/entity-services/entity-entity.service';
import { ListFilterService } from '../services/list-filter.service';
import { ViewEntityService } from '../services/entity-services/view-entity.service';
import { testQuery } from '../services/query-testing';
import { UnparsedEditsService } from '../services/unparsed-edits.service';
import { QueryStore } from '../store/query-store';
import { OpenViewDialogComponent } from './open-view-dialog.component';
import { ViewList, ViewModel } from './view-list';

describe('OpenViewDialogComponent (PER-348)', () => {
  const environment: EnvironmentModel = {
    url: 'https://dev.crm.dynamics.com', apiUrl: 'https://dev.crm.dynamics.com', friendlyName: 'Dev', urlName: 'dev'
  };
  const view = (name: string, personal = false): ViewModel =>
    ({ id: name, name, description: '', personal, queryType: 0, isDefault: false });

  let context: { inNewTab: boolean };
  let session: SessionStore;
  let list: () => Observable<ViewList>;
  let fetchXml: () => Observable<string>;
  let authProvider: { copySession: ReturnType<typeof vi.fn>, closeSession: ReturnType<typeof vi.fn> };
  let dialogRef: { close: ReturnType<typeof vi.fn> };
  let signInTo: ReturnType<typeof vi.fn>;
  let connecting$: BehaviorSubject<boolean>;
  let fixture: ComponentFixture<OpenViewDialogComponent>;

  const element = () => fixture.nativeElement as HTMLElement;
  const text = () => element().textContent!.replace(/\s+/g, ' ');
  const rows = () => Array.from(element().querySelectorAll('.view-row .name'), row => row.textContent!.trim());
  const button = (label: string) => Array.from(element().querySelectorAll('button'))
    .find(candidate => candidate.textContent!.trim() === label)!;
  const tableInput = () => element().querySelector<HTMLInputElement>('#open-view-table')!;
  const searchInput = () => element().querySelector<HTMLInputElement>('#open-view-search')!;

  async function settle(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  async function open(inNewTab = false): Promise<void> {
    context.inNewTab = inNewTab;
    fixture = TestBed.createComponent(OpenViewDialogComponent);
    await settle();
  }

  async function click(label: string): Promise<void> {
    button(label).click();
    await settle();
  }

  beforeEach(() => {
    context = { inNewTab: false };
    session = sessionOf(environment);
    list = () => of({ views: [view('Mine', true), view('Active')] });
    fetchXml = () => of('<fetch><entity name="account" /></fetch>');
    authProvider = { copySession: vi.fn(async () => { }), closeSession: vi.fn(async () => { }) };
    dialogRef = { close: vi.fn() };
    signInTo = vi.fn(() => of({ success: true }));
    connecting$ = new BehaviorSubject(false);

    TestBed.configureTestingModule({
      providers: [
        QueryStore,
        { provide: DIALOG_DATA, useValue: context },
        { provide: BrnDialogRef, useValue: Object.assign(dialogRef, { titleId: () => 'title' }) },
        { provide: ViewEntityService, useValue: { list: () => list(), fetchXml: () => fetchXml() } },
        { provide: EntityEntityService, useValue: { getEntities: () => of([{ logicalName: 'account' }]), changes$: NEVER } },
        { provide: SessionStore, useValue: session },
        { provide: SessionService, useValue: { connecting$, signInTo } },
        { provide: SESSION_ID, useValue: 'source' },
        { provide: AuthProvider, useValue: authProvider }
      ]
    });
    testQuery().root.children[0].setAttribute('name', 'account');
  });

  it('lists the views of the table of the query, personal ones first, and filters them', async () => {
    await open();

    expect(rows()).toEqual(['Mine', 'Active']);
    expect(text()).toContain('Opens in this tab');
    expect(document.activeElement).toBe(searchInput());

    await click('System');
    expect(rows()).toEqual(['Active']);
  });

  it('lists the tables without what the list filter hides (PER-358)', async () => {
    vi.spyOn(TestBed.inject(EntityEntityService), 'getEntities').mockReturnValue(of([
      { logicalName: 'account', displayName: 'Account', entitySetName: 'accounts' },
      { logicalName: 'contact', displayName: 'Contact', entitySetName: 'contacts' }
    ]));
    vi.spyOn(TestBed.inject(ListFilterService), 'tables$').mockReturnValue(
      of({ status: 'on', name: 'Contoso Core', shortName: 'Contoso Core', hidden: new Set(['contact']) }));
    await open();

    let tables: string[] = [];
    let hidden = 0;
    fixture.componentInstance.filteredEntities$.subscribe(list => tables = list.map(table => table.logicalName));
    fixture.componentInstance.entityFilter$.subscribe(filter => hidden = filter.hidden);

    expect(tables).toEqual(['account']);
    expect(hidden).toBe(1);
  });

  it('gives the query of the picked view for this tab, without a new session', async () => {
    await open();

    element().querySelector<HTMLElement>('.view-row')!.click();
    await settle();

    expect(dialogRef.close).toHaveBeenCalledWith({ name: 'Mine', xml: '<fetch><entity name="account" /></fetch>' });
    expect(authProvider.copySession).not.toHaveBeenCalled();
  });

  it('copies the session for a new tab', async () => {
    await open(true);

    element().querySelector<HTMLElement>('.view-row')!.click();
    await settle();

    const [source, copy] = authProvider.copySession.mock.calls[0];
    expect(source).toBe('source');
    expect(dialogRef.close).toHaveBeenCalledWith({ name: 'Mine', xml: '<fetch><entity name="account" /></fetch>', sessionId: copy });
  });

  it('stays open and says why when the view cannot be opened', async () => {
    authProvider.copySession.mockRejectedValue(new Error('No store'));
    await open(true);

    element().querySelector<HTMLElement>('.view-row')!.click();
    await settle();

    expect(text()).toContain('The view could not be opened. No store');
    expect(dialogRef.close).not.toHaveBeenCalled();
  });

  it('asks for the sign-in that expired, and loads the list after it', async () => {
    list = () => throwError(() => new RequestNotSentError('Sign in is required', true));
    await open();

    expect(text()).toContain('Sign in to see the views of Dev.');
    expect(text()).not.toContain('Loading views');

    await click('Sign in');
    expect(signInTo).toHaveBeenCalledWith(environment);

    list = () => of({ views: [view('Active')] });
    session.announceSignInCompleted();
    await settle();

    expect(rows()).toEqual(['Active']);
  });

  it('asks for an environment when the tab has none', async () => {
    session.setEnvironment(null);
    await open();

    expect(text()).toContain('Choose an environment to see its views.');
    expect(document.activeElement).toBe(button('Choose environment…'));
    await click('Choose environment…');

    expect(dialogRef.close).toHaveBeenCalledWith('choose-environment');
  });

  it('focuses the empty table field without opening its list', async () => {
    testQuery().root.children[0].setAttribute('name', '');
    await open();

    expect(document.activeElement).toBe(tableInput());
    expect(tableInput().getAttribute('aria-expanded')).toBe('false');
    expect(text()).toContain('Choose a table to see its views.');

    tableInput().click();
    await settle();
    expect(tableInput().getAttribute('aria-expanded')).toBe('true');
  });

  it('clears the table, and keeps the focus in its field with the list closed', async () => {
    await open();

    element().querySelector<HTMLElement>('[aria-label="Clear table"]')!.click();
    await settle();

    expect(tableInput().value).toBe('');
    expect(text()).toContain('Choose a table to see its views.');
    expect(rows()).toEqual([]);
    expect(document.activeElement).toBe(tableInput());
    expect(tableInput().getAttribute('aria-expanded')).toBe('false');
  });

  it('closes on Escape from the clear button, and leaves the focus to the dialog', async () => {
    const toTree = vi.fn();
    TestBed.inject(UnparsedEditsService).focusTree$.subscribe(toTree);
    await open();
    const clear = element().querySelector<HTMLElement>('[aria-label="Clear table"]')!;
    clear.focus();

    clear.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

    expect(dialogRef.close).toHaveBeenCalled();
    expect(toTree).not.toHaveBeenCalled();
  });

  it('forgets a view that did not open for lack of a sign-in once the user signs in', async () => {
    fetchXml = () => throwError(() => new RequestNotSentError('Sign in is required', true));
    await open();
    element().querySelector<HTMLElement>('.view-row')!.click();
    await settle();
    expect(text()).toContain('The view could not be opened. Sign in is required');

    session.announceSignInCompleted();
    await settle();

    expect(text()).not.toContain('The view could not be opened.');
  });

  describe('when the focused button goes away', () => {
    // The answer comes later, so the button is gone for a while
    async function tryAgain(): Promise<Subject<ViewList>> {
      list = () => of({ views: [], systemError: 'No access' });
      await open();
      const answer = new Subject<ViewList>();
      list = () => answer;
      button('Try again').focus();
      button('Try again').click();
      return answer;
    }

    async function signInAndWait(): Promise<Subject<LoginResult>> {
      list = () => throwError(() => new RequestNotSentError('Sign in is required', true));
      const result = new Subject<LoginResult>();
      signInTo.mockImplementation(() => {
        connecting$.next(true);
        return result;
      });
      await open();
      button('Sign in').focus();
      await click('Sign in');
      // What the browser does with a button that is disabled while it has the focus
      (document.activeElement as HTMLElement).blur();
      return result;
    }

    function answerSignIn(result: Subject<LoginResult>, answer: LoginResult): void {
      result.next(answer);
      connecting$.next(false);
    }

    it('moves to the search after "Try again"', async () => {
      const answer = await tryAgain();
      await settle();
      expect(document.activeElement).toBe(searchInput());

      answer.next({ views: [view('Active')] });
      await settle();
      expect(document.activeElement).toBe(searchInput());
    });

    it('stays where the user went', async () => {
      await tryAgain();
      tableInput().focus();
      await settle();

      expect(document.activeElement).toBe(tableInput());
    });

    it('moves to the search after the sign-in', async () => {
      const result = await signInAndWait();

      list = () => of({ views: [view('Active')] });
      answerSignIn(result, { success: true });
      session.announceSignInCompleted();
      await settle();

      expect(rows()).toEqual(['Active']);
      expect(document.activeElement).toBe(searchInput());
    });

    it('goes back to "Sign in" when the sign-in fails', async () => {
      const result = await signInAndWait();

      answerSignIn(result, { success: false, error: 'Cancelled' });
      await settle();

      expect(text()).toContain('Cancelled');
      expect(document.activeElement).toBe(button('Sign in'));
    });
  });

  it.each([
    ['Personal views could not be loaded.', () => of({ views: [view('Active')], personalError: 'No access' })],
    ['System views could not be loaded.', () => of({ views: [view('Mine', true)], systemError: 'No access' })],
    ['The views could not be loaded.', () => of({ views: [], personalError: 'No access', systemError: 'No access' })],
    ['The views could not be loaded.', () => throwError(() => new Error('No access'))]
  ])('says "%s" about what is missing', async (title, answer) => {
    list = answer;
    await open();

    expect(element().querySelector('.load-error p')!.textContent).toBe(title);
    expect(text()).toContain('No access');
  });

  it('forgets why a view did not open once the table is another one', async () => {
    authProvider.copySession.mockRejectedValue(new Error('No store'));
    await open(true);
    element().querySelector<HTMLElement>('.view-row')!.click();
    await settle();

    fixture.componentInstance.pickTable('account');
    await settle();
    expect(text()).toContain('The view could not be opened. No store');

    fixture.componentInstance.pickTable('contact');
    await settle();
    expect(text()).not.toContain('The view could not be opened.');
    expect(text()).toContain('Opens in a new tab');
  });
});
