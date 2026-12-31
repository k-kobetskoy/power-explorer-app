import { TestBed } from '@angular/core/testing';
import { HttpTestingController, TestRequest } from '@angular/common/http/testing';
import { SessionStore } from 'src/app/services/session-store';
import { provideQueryBuilderTesting } from '../query-builder-test-providers';
import { MAX_TABLES_TO_ASK, NAME_BATCH_SIZE, NamedRecord, RecordPage, RecordService, RecordTable, containsFilter } from './record.service';

// PER-354: the records of a lookup, by name
describe('RecordService', () => {
  const ID = '8c1d2e4f-0000-0000-0000-000000000001';
  const API = 'https://example.test/api/data/v9.2';

  const table = (logicalName: string, nameColumn = 'fullname'): RecordTable => ({
    logicalName, label: logicalName, entitySetName: `${logicalName}s`, idColumn: `${logicalName}id`, nameColumn
  });
  const contact = table('contact');
  const account = table('account', 'name');

  const environment = (name: string) => ({ url: `https://${name}.test`, apiUrl: `https://${name}.test`, friendlyName: name, urlName: name });

  let service: RecordService;
  let session: SessionStore;
  let http: HttpTestingController;
  let names: ReadonlyMap<string, NamedRecord>;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: provideQueryBuilderTesting() });
    session = TestBed.inject(SessionStore);
    session.setEnvironment(environment('example'));
    service = TestBed.inject(RecordService);
    http = TestBed.inject(HttpTestingController);
    names = new Map();
  });

  afterEach(() => http.verify());

  const ask = (tables: RecordTable[], references: { id: string; uitype?: string }[]) =>
    service.namesOf(tables, references).subscribe(found => names = found);
  const requestFor = (entitySet: string): TestRequest => http.expectOne(request => request.url.startsWith(`${API}/${entitySet}?`));
  const queryOf = (request: TestRequest): string => decodeURIComponent(request.request.url.split('?')[1]);

  it('asks for one record more than a page, by name, and says when there are more', () => {
    let page: RecordPage | undefined;
    service.search(account, { createdOn: true }).subscribe(result => page = result);

    const request = requestFor('accounts');
    expect(queryOf(request)).toBe('$select=accountid,name,createdon&$orderby=name&$top=51');
    request.flush({ value: Array.from({ length: 51 }, (_, index) => ({ accountid: `${index}`, name: `A ${index}` })) });

    expect(page!.records.length).toBe(50);
    expect(page!.more).toBe(true);
  });

  it('finds a text with contains, and a record id by its key', () => {
    service.search(account, { term: 'Contoso', createdOn: false }).subscribe();
    service.search(account, { term: ID, id: ID, createdOn: false }).subscribe();

    const [byName, byId] = http.match(() => true);
    expect(queryOf(byName)).toContain("$filter=contains(name,'Contoso')");
    expect(queryOf(byId)).toContain(`$filter=accountid eq ${ID}`);
    byName.flush({ value: [] });
    byId.flush({ value: [] });
  });

  it('keeps a quote and the pattern characters as text', () => {
    expect(decodeURIComponent(containsFilter('name', "O'Neil 100% [a_b]"))).toBe("contains(name,'O''Neil 100[%] [[]a[_]b]')");
    expect(containsFilter('name', 'R&D #1+')).toBe("contains(name,'R%26D%20%231%2B')");
  });

  it('asks only the table of a `uitype` the column has', () => {
    ask([account, contact], [{ id: ID, uitype: 'Contact' }]);

    requestFor('contacts').flush({ value: [{ contactid: ID.toUpperCase(), fullname: 'Dana Contoso' }] });

    expect(names.get(ID)).toEqual({ name: 'Dana Contoso', table: contact });
  });

  it('asks every table when the `uitype` is not of the column', () => {
    ask([account, contact], [{ id: ID, uitype: 'systemuser' }]);

    requestFor('accounts').flush({ value: [] });
    requestFor('contacts').flush({ value: [{ contactid: ID, fullname: 'Dana Contoso' }] });

    expect(names.get(ID)?.table).toBe(contact);
  });

  it('asks the table of a picked record, and nothing for a name it has', () => {
    service.remember('account.ownerid', contact, { id: ID, name: 'Dana Contoso' });

    ask([account, contact], [{ id: ID }]);

    expect(names.get(ID)?.name).toBe('Dana Contoso');
  });

  it('asks no table when there are too many to try', () => {
    const tables = Array.from({ length: MAX_TABLES_TO_ASK + 1 }, (_, index) => table(`t${index}`));

    ask(tables, [{ id: ID }]);

    expect(names.size).toBe(0);
  });

  it('asks for the names of a long list in batches', () => {
    const ids = Array.from({ length: NAME_BATCH_SIZE + 1 }, (_, index) => `8c1d2e4f-0000-0000-0000-${String(index).padStart(12, '0')}`);

    ask([account], ids.map(id => ({ id })));

    const requests = http.match(() => true);
    expect(requests.map(request => queryOf(request).split(' or ').length)).toEqual([NAME_BATCH_SIZE, 1]);
    requests.forEach(request => request.flush({ value: [] }));
  });

  it('says nothing when the name cannot be read, and asks again next time', () => {
    const failed = vi.fn();
    service.namesOf([account], [{ id: ID }]).subscribe({ next: found => names = found, error: failed });

    requestFor('accounts').flush({}, { status: 403, statusText: 'Forbidden' });

    expect(failed).not.toHaveBeenCalled();
    expect(names.size).toBe(0);

    ask([account], [{ id: ID }]);
    requestFor('accounts').flush({ value: [] });
  });

  it('forgets the names with the environment, also a name that arrives late', () => {
    ask([account], [{ id: ID }]);
    const late = requestFor('accounts');

    session.setEnvironment(environment('other'));
    late.flush({ value: [{ accountid: ID, name: 'Contoso' }] });
    session.setEnvironment(environment('example'));

    ask([account], [{ id: ID }]);
    requestFor('accounts').flush({ value: [] });
  });
});
