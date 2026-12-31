import { provideHttpClient, withInterceptors, withXhr } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { throwError } from 'rxjs';
import { EnvironmentModel } from 'src/app/models/environment-model';
import { RequestNotSentError } from 'src/app/models/request-not-sent-error';
import { LIST_FILTER_STORAGE_KEY, ListFilterSettingsService } from 'src/app/services/list-filter-settings.service';
import { SessionStore } from 'src/app/services/session-store';
import { sessionOf } from 'src/app/services/session-store.testing';
import { SignInState } from '../../../tabs/sign-in-state';
import { ANY_PROPERTIES, ListFilterChoice, ListFilterState } from '../models/list-filter';
import { ListFilterService } from './list-filter.service';

const environment: EnvironmentModel = { url: 'https://org.crm.dynamics.com', apiUrl: 'https://org.crm.dynamics.com', friendlyName: 'Test', urlName: 'org' };
const SOLUTION = '11111111-1111-1111-1111-111111111111';
const PUBLISHER = '22222222-2222-2222-2222-222222222222';

const choice: ListFilterChoice = {
  source: { kind: 'solution', id: SOLUTION, name: 'Contoso Core' }, tables: ANY_PROPERTIES, columns: ANY_PROPERTIES
};

const solutions = {
  value: [{ solutionid: SOLUTION, uniquename: 'core', friendlyname: 'Contoso Core', ismanaged: false,
    publisherid: { publisherid: PUBLISHER, uniquename: 'contoso', friendlyname: 'Contoso' } }]
};

const tableRow = (name: string, custom = false) =>
  ({ LogicalName: name, MetadataId: `${name}-id`, IsCustomEntity: custom, IsManaged: false, IsValidForAdvancedFind: true });
const tables = { value: [tableRow('account'), tableRow('contact'), tableRow('lead')] };

const columnRow = (name: string, key = false) => ({
  LogicalName: name, MetadataId: `${name}-id`, IsCustomAttribute: false, IsManaged: false, IsValidForAdvancedFind: { Value: true },
  IsPrimaryId: key, IsPrimaryName: false
});
const columns = { value: [columnRow('contactid', true), columnRow('fullname'), columnRow('fax')] };

const tableComponent = (name: string, behavior: number) => ({ objectid: `${name}-id`, componenttype: 1, rootcomponentbehavior: behavior });

const isSolutions = (url: string) => url.includes('/solutions?');
const isContent = (url: string) => url.includes('/solutioncomponents');
const isTables = (url: string) => url.includes('/EntityDefinitions?');
const isColumns = (url: string) => url.includes('/Attributes?');

describe('ListFilterService (PER-358)', () => {
  let http: HttpTestingController;
  let service: ListFilterService;
  let states: ListFilterState[];
  let signedIn: boolean;

  beforeEach(() => {
    localStorage.removeItem(LIST_FILTER_STORAGE_KEY);
    signedIn = true;
    states = [];
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withXhr(), withInterceptors([(req, next) =>
          signedIn ? next(req) : throwError(() => new RequestNotSentError('Sign in is required', true))])),
        provideHttpClientTesting(),
        { provide: SessionStore, useValue: sessionOf(environment) }
      ]
    });
    http = TestBed.inject(HttpTestingController);
    service = TestBed.inject(ListFilterService);
  });

  afterEach(() => {
    localStorage.removeItem(LIST_FILTER_STORAGE_KEY);
    http.verify();
  });

  const last = () => states[states.length - 1];
  const hidden = () => [...last().hidden].sort();
  const watchTables = () => service.tables$().subscribe(state => states.push(state));
  const answer = (matching: (url: string) => boolean, body: object) => http.expectOne(request => matching(request.url)).flush(body);

  function answerTables(components: object[]): void {
    answer(isSolutions, solutions);
    answer(isContent, { value: components });
    answer(isTables, tables);
  }

  it('asks for nothing while nothing is chosen or the filter is off', () => {
    watchTables();
    expect(last().status).toBe('none');

    service.apply(choice);
    http.expectOne(request => isSolutions(request.url));
    service.turnOff();

    expect(last()).toEqual(expect.objectContaining({ status: 'off', name: 'Contoso Core' }));
    expect(last().hidden.size).toBe(0);
  });

  it('keeps the lists full while it loads, then hides the tables outside the solution', () => {
    service.apply(choice);
    watchTables();
    expect(last()).toEqual(expect.objectContaining({ status: 'loading' }));
    expect(last().hidden.size).toBe(0);

    answerTables([tableComponent('account', 0)]);

    expect(last().status).toBe('on');
    expect(hidden()).toEqual(['contact', 'lead']);
  });

  it('reads every page of a long content', () => {
    service.apply(choice);
    watchTables();
    answer(isSolutions, solutions);
    const next = `${environment.apiUrl}/api/data/v9.2/solutioncomponents?$skiptoken=2`;
    answer(isContent, { value: [tableComponent('account', 0)], '@odata.nextLink': next });
    answer(url => url === next, { value: [tableComponent('contact', 0)] });
    answer(isTables, tables);

    expect(hidden()).toEqual(['lead']);
  });

  it('asks for the content of all visible solutions of a publisher at once', () => {
    service.apply({ ...choice, source: { kind: 'publisher', id: PUBLISHER, name: 'Contoso' } });
    watchTables();
    answer(isSolutions, solutions);

    const request = http.expectOne(candidate => isContent(candidate.url));
    expect(request.request.url).toContain(`solutionid/_publisherid_value eq ${PUBLISHER} and solutionid/isvisible eq true`);
    request.flush({ value: [tableComponent('lead', 2)] });
    answer(isTables, tables);

    expect(hidden()).toEqual(['account', 'contact']);
  });

  it('shows the key and the columns of the solution for a table with only some of its columns', () => {
    service.apply(choice);
    service.columns$('contact').subscribe(state => states.push(state));
    answerTables([tableComponent('contact', 1), { objectid: 'fax-id', componenttype: 2 }]);
    answer(isColumns, columns);

    expect(hidden()).toEqual(['fullname']);
  });

  it('asks for no columns of a table that has all of them in the solution', () => {
    service.apply(choice);
    service.columns$('contact').subscribe(state => states.push(state));
    answerTables([tableComponent('contact', 0)]);

    expect(last().status).toBe('on');
    expect(last().hidden.size).toBe(0);
  });

  it('says that the solution is gone and hides nothing', () => {
    service.apply(choice);
    watchTables();
    answer(isSolutions, { value: [] });

    expect(last()).toEqual(expect.objectContaining({ status: 'missing', shortName: 'Contoso Core' }));
    expect(last().hidden.size).toBe(0);
  });

  it('says that the load failed, and tries again when asked', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    service.apply(choice);
    watchTables();
    http.expectOne(request => isSolutions(request.url)).flush('boom', { status: 500, statusText: 'Server Error' });

    expect(last().status).toBe('failed');

    service.retry();
    answerTables([tableComponent('lead', 0)]);
    expect(hidden()).toEqual(['account', 'contact']);
  });

  it('says that the sign-in is needed, when the tab says so', () => {
    signedIn = false;
    service.apply(choice);
    watchTables();
    TestBed.inject(SignInState).set(true);

    expect(last().status).toBe('sign-in');
  });

  it('keeps the choice of each environment by itself, also while it is off', () => {
    const settings = TestBed.inject(ListFilterSettingsService);
    const other = { ...environment, apiUrl: 'https://other.crm.dynamics.com', url: 'https://other.crm.dynamics.com' };
    service.apply(choice);
    service.turnOff();

    expect(settings.filterOf(environment)).toEqual({ ...choice, on: false });
    expect(settings.filterOf(other)).toBeUndefined();
    expect(JSON.parse(localStorage.getItem(LIST_FILTER_STORAGE_KEY)!)).toEqual({ [environment.apiUrl]: { ...choice, on: false } });
  });

  it('keeps what another window has stored for another environment', () => {
    const settings = TestBed.inject(ListFilterSettingsService);
    const other = { apiUrl: 'https://other.crm.dynamics.com' };
    localStorage.setItem(LIST_FILTER_STORAGE_KEY, JSON.stringify({ [other.apiUrl]: { ...choice, on: true } }));

    settings.setFilter(environment, { ...choice, on: true });

    expect(Object.keys(JSON.parse(localStorage.getItem(LIST_FILTER_STORAGE_KEY)!))).toEqual([other.apiUrl, environment.apiUrl]);
    expect(settings.filterOf(other)?.on).toBe(true);
  });
});
