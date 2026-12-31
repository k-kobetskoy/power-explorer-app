import { HttpInterceptorFn, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom, throwError } from 'rxjs';
import { RequestNotSentError } from 'src/app/models/request-not-sent-error';
import { SessionStore } from 'src/app/services/session-store';
import { sessionOf } from 'src/app/services/session-store.testing';
import { ViewList, ViewModel } from '../../open-view/view-list';
import { ViewEntityService, isSignInRequired } from './view-entity.service';

describe('ViewEntityService (PER-348)', () => {
  const url = 'https://dev.crm.dynamics.com';
  let signInNeeded: boolean;
  let service: ViewEntityService;
  let http: HttpTestingController;

  const signInCheck: HttpInterceptorFn = (request, next) =>
    signInNeeded ? throwError(() => new RequestNotSentError('Sign in is required', true)) : next(request);

  const personalRequest = () => http.expectOne(request => request.url.startsWith(`${url}/api/data/v9.2/userqueries?`));
  const systemRequest = () => http.expectOne(request => request.url.startsWith(`${url}/api/data/v9.2/savedqueries?`));

  beforeEach(() => {
    signInNeeded = false;
    TestBed.configureTestingModule({
      providers: [
        ViewEntityService,
        provideHttpClient(withInterceptors([signInCheck])),
        provideHttpClientTesting(),
        { provide: SessionStore, useValue: sessionOf({ url, apiUrl: url, friendlyName: 'dev', urlName: 'dev' }) }
      ]
    });
    service = TestBed.inject(ViewEntityService);
    http = TestBed.inject(HttpTestingController);
    vi.spyOn(console, 'error').mockImplementation(() => { });
  });

  afterEach(() => http.verify());

  it('asks for the active views of the table that have a query', () => {
    service.list('account').subscribe();

    const personal = personalRequest().request.url;
    const system = systemRequest().request.url;

    expect(personal).toContain(`returnedtypecode eq 'account' and statecode eq 0 and fetchxml ne null`);
    expect(system).toContain(`returnedtypecode eq 'account' and statecode eq 0 and fetchxml ne null`);
    expect(system).toContain('(querytype eq 0 or querytype eq 1 or querytype eq 2 or querytype eq 4 or querytype eq 64)');
    expect(personal + system).not.toContain('$select=fetchxml');
  });

  it('joins both lists, personal views first', async () => {
    const list = firstValueFrom(service.list('account'));

    personalRequest().flush({ value: [{ userqueryid: 'p', name: 'Mine', querytype: 0 }] });
    systemRequest().flush({ value: [{ savedqueryid: 's', name: 'Active', description: 'All active', querytype: 0, isdefault: true }] });

    expect(await list).toEqual<ViewList>({
      views: [
        { id: 'p', name: 'Mine', description: '', personal: true, queryType: 0, isDefault: false },
        { id: 's', name: 'Active', description: 'All active', personal: false, queryType: 0, isDefault: true }
      ],
      personalError: undefined,
      systemError: undefined
    });
  });

  it('keeps one list when the other fails, with the reason', async () => {
    const list = firstValueFrom(service.list('account'));

    personalRequest().flush({ error: { message: 'No read access to User Query' } }, { status: 403, statusText: 'Forbidden' });
    systemRequest().flush({ value: [{ savedqueryid: 's', name: 'Active', querytype: 0 }] });

    const { views, personalError, systemError } = await list;
    expect(views.map(view => view.name)).toEqual(['Active']);
    expect(personalError).toBe('No read access to User Query');
    expect(systemError).toBeUndefined();
  });

  it('fails as a whole when a sign-in is needed', async () => {
    signInNeeded = true;

    await expect(firstValueFrom(service.list('account'))).rejects.toSatisfy(isSignInRequired);
  });

  it.each([[true, 'userqueries'], [false, 'savedqueries']])(
    'reads the query the view has now (personal: %s)', async (personal, entitySet) => {
      const xml = firstValueFrom(service.fetchXml({ id: 'an-id', personal } as ViewModel));

      http.expectOne(`${url}/api/data/v9.2/${entitySet}(an-id)?$select=fetchxml`).flush({ fetchxml: '<fetch/>' });

      expect(await xml).toBe('<fetch/>');
    });

  it('takes the id of the view out of its query', async () => {
    const xml = firstValueFrom(service.fetchXml({ id: 'an-id', personal: false } as ViewModel));

    http.expectOne(() => true).flush({
      fetchxml: '<fetch version="1.0" savedqueryid="{an-id}" mapping="logical"><entity name="account" savedqueryid="kept" /></fetch>'
    });

    expect(await xml).toBe('<fetch version="1.0" mapping="logical"><entity name="account" savedqueryid="kept" /></fetch>');
  });

  it('fails for a view that has no query any more', async () => {
    const xml = firstValueFrom(service.fetchXml({ id: 'an-id', personal: false } as ViewModel));

    http.expectOne(() => true).flush({ fetchxml: null });

    await expect(xml).rejects.toThrow('The view has no query.');
  });
});
