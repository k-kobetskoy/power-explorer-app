import type { Mock } from 'vitest';
import { provideHttpClient, withXhr } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { NameSuggestion } from './attribute-value-completion';
import { EditorMetadataNames } from './editor-metadata-names';
import { EnvironmentModel } from 'src/app/models/environment-model';
import { METADATA_CACHE_STORAGE_KEY } from 'src/app/services/metadata-cache-settings.service';
import { SessionStore } from 'src/app/services/session-store';
import { sessionOf } from 'src/app/services/session-store.testing';
import { AttributeEntityService } from '../services/entity-services/attribute-entity.service';
import { EntityEntityService } from '../services/entity-services/entity-entity.service';

describe('EditorMetadataNames', () => {
  const first: EnvironmentModel = { url: 'https://first.example.invalid', apiUrl: 'https://first.example.invalid', friendlyName: 'First', urlName: 'first' };
  const second: EnvironmentModel = { url: 'https://second.example.invalid', apiUrl: 'https://second.example.invalid', friendlyName: 'Second', urlName: 'second' };

  const entityList = (...names: string[]) => ({
    value: names.map(name => ({
      LogicalName: name, DisplayName: { UserLocalizedLabel: { Label: name.toUpperCase() } }, EntitySetName: `${name}s`, PrimaryIdAttribute: `${name}id`
    }))
  });
  const columnList = (...names: string[]) => ({
    value: names.map(name => ({ LogicalName: name, DisplayName: {}, AttributeType: 'String', IsValidForForm: true }))
  });

  let http: HttpTestingController;
  let session: SessionStore;
  let names: EditorMetadataNames;
  let received: (NameSuggestion[] | null)[];

  const isEntities = (request: TestRequest['request']) => request.url.includes('/EntityDefinitions?');
  const isColumns = (request: TestRequest['request']) => request.url.includes('/Attributes?');

  function ask(source: ReturnType<EditorMetadataNames['entities']>): void {
    source.subscribe(value => received.push(value));
  }

  beforeEach(() => {
    received = [];
    session = sessionOf(first);
    TestBed.configureTestingModule({
      providers: [provideHttpClient(withXhr()), provideHttpClientTesting(), { provide: SessionStore, useValue: session }]
    });
    http = TestBed.inject(HttpTestingController);
    names = new EditorMetadataNames(TestBed.inject(EntityEntityService), TestBed.inject(AttributeEntityService));
  });

  afterEach(() => {
    names.dispose();
    localStorage.removeItem(METADATA_CACHE_STORAGE_KEY);
    http.verify();
  });

  it('gives the entities by logical name, with the display name', () => {
    ask(names.entities());
    http.expectOne(isEntities).flush(entityList('contact', 'account'));

    expect(received).toEqual([[
      { logicalName: 'account', displayName: 'ACCOUNT' },
      { logicalName: 'contact', displayName: 'CONTACT' }
    ]]);
  });

  it('gives the columns of an entity from the list, and the join columns for from and to', () => {
    ask(names.columns('Account', false));
    http.expectOne(isEntities).flush(entityList('account'));
    const columns = http.expectOne(isColumns);
    expect(columns.request.url).toContain("EntityDefinitions(LogicalName='account')");
    columns.flush(columnList('name', 'accountid'));
    expect(received[0]!.map(column => column.logicalName)).toEqual(['accountid', 'name']);

    ask(names.columns('account', true));
    const join = http.expectOne(isColumns);
    join.flush(columnList('accountid'));
    expect(received[1]!.map(column => column.logicalName)).toEqual(['accountid']);
  });

  it('does not ask for the columns of an entity that is not in the list', () => {
    ask(names.columns('acc', false));
    http.expectOne(isEntities).flush(entityList('account'));

    expect(received).toEqual([null]);
    http.expectNone(isColumns);
  });

  it('gives nothing and sends nothing without an environment', () => {
    session.setEnvironment(null);

    ask(names.entities());
    ask(names.columns('account', false));

    expect(received).toEqual([null, null]);
    http.expectNone(() => true);
  });

  it('stays silent while the stream waits for a sign-in, and keeps the request that was started', () => {
    ask(names.entities());
    const request = http.expectOne(isEntities);

    expect(received).toEqual([]);

    request.flush(entityList('account'));
    ask(names.entities());
    http.expectNone(isEntities);
    expect(received.length).toBe(2);
  });

  describe('after a load that failed', () => {
    let consoleError: Mock;

    beforeEach(() => consoleError = vi.spyOn(console, 'error').mockReturnValue(undefined));

    it('gives nothing and sends no new request on the next calls, as when typing goes on', () => {
      ask(names.entities());
      http.expectOne(isEntities).flush('boom', { status: 500, statusText: 'Server Error' });
      expect(received).toEqual([null]);
      expect(consoleError).toHaveBeenCalledTimes(1);

      for (let typed = 0; typed < 5; typed++) {
        ask(names.entities());
        ask(names.columns('account', false));
      }

      expect(received.length).toBe(11);
      expect(received.every(value => value === null)).toBe(true);
      http.expectNone(() => true);
      expect(consoleError).toHaveBeenCalledTimes(1);
    });

    it('tries again after the environment changes', () => {
      ask(names.entities());
      http.expectOne(isEntities).flush('boom', { status: 500, statusText: 'Server Error' });

      session.setEnvironment(second);
      ask(names.entities());
      http.expectOne(request => isEntities(request) && request.url.startsWith(second.url)).flush(entityList('contact'));

      expect(received[1]!.map(entity => entity.logicalName)).toEqual(['contact']);
    });

    it('does not retry the entity list for a column failure, and fails each list on its own', () => {
      ask(names.columns('account', false));
      http.expectOne(isEntities).flush(entityList('account', 'contact'));
      http.expectOne(isColumns).flush('boom', { status: 500, statusText: 'Server Error' });
      expect(received).toEqual([null]);

      ask(names.columns('account', false));
      http.expectNone(isColumns);
      expect(received).toEqual([null, null]);

      ask(names.columns('contact', false));
      http.expectOne(isColumns).flush(columnList('fullname'));
      expect(received[2]!.map(column => column.logicalName)).toEqual(['fullname']);
    });
  });

  it('gives the names of the new environment after a switch, not the ones of the previous', () => {
    ask(names.entities());
    http.expectOne(isEntities).flush(entityList('account'));

    session.setEnvironment(second);
    ask(names.entities());
    http.expectOne(request => isEntities(request) && request.url.startsWith(second.url)).flush(entityList('invoice'));

    expect(received.map(list => list!.map(entity => entity.logicalName))).toEqual([['account'], ['invoice']]);
  });

  it('gives nothing after the environment is closed', () => {
    ask(names.entities());
    http.expectOne(isEntities).flush(entityList('account'));

    session.setEnvironment(null);
    ask(names.entities());

    expect(received[1]).toBeNull();
  });
});
