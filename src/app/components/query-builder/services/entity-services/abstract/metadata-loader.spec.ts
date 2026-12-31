import { provideHttpClient, withInterceptors, withXhr } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { BehaviorSubject, throwError } from 'rxjs';
import { EnvironmentModel } from 'src/app/models/environment-model';
import { RequestNotSentError } from 'src/app/models/request-not-sent-error';
import { AttributeModel } from 'src/app/models/incoming/attrubute/attribute-model';
import { CacheStorageService } from 'src/app/services/data-sorage/cache-storage.service';
import { METADATA_CACHE_STORAGE_KEY, MetadataCacheSettingsService } from 'src/app/services/metadata-cache-settings.service';
import { SessionStore } from 'src/app/services/session-store';
import { sessionOf } from 'src/app/services/session-store.testing';
import { AttributeEntityService } from '../attribute-entity.service';
import { BooleanEntityService } from '../boolean-entity.service';

describe('MetadataLoader', () => {
  const environment: EnvironmentModel = { url: 'https://org.crm.dynamics.com', apiUrl: 'https://org.crm.dynamics.com', friendlyName: 'Test', urlName: 'org' };
  const attributes = { value: [{ LogicalName: 'name', DisplayName: {}, AttributeType: 'String', IsValidForForm: true }] };
  const isAttributes = (url: string) => url.includes('/Attributes?');

  let http: HttpTestingController;
  let session: SessionStore;
  let service: AttributeEntityService;
  let signedIn: boolean;

  beforeEach(() => {
    signedIn = true;
    session = sessionOf(environment);
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withXhr(), withInterceptors([(req, next) =>
          signedIn ? next(req) : throwError(() => new RequestNotSentError('Sign in is required', true))])),
        provideHttpClientTesting(),
        { provide: SessionStore, useValue: session }
      ]
    });
    http = TestBed.inject(HttpTestingController);
    service = TestBed.inject(AttributeEntityService);
  });

  afterEach(() => {
    localStorage.removeItem(METADATA_CACHE_STORAGE_KEY);
    http.verify();
  });

  it('uses one cache entry for names that differ in case, and sends one request', () => {
    const lists: AttributeModel[][] = [];
    service.getAttributes('Account').subscribe(list => lists.push(list));
    service.getAttributes(' account ').subscribe(list => lists.push(list));

    http.expectOne(request => isAttributes(request.url)).flush(attributes);

    expect(lists.length).toBe(2);
    expect(lists[0]).toEqual([{ logicalName: 'name', displayName: '', attributeType: 'String' }]);
  });

  describe('the hierarchical keys of an entity (PER-176)', () => {
    const isHierarchy = (url: string) => url.includes('/OneToManyRelationships?');

    it('keeps the answer that there is no hierarchy, so the next call sends no request', () => {
      const answers: unknown[] = [];
      service.getHierarchyKeys('pet_task').subscribe(keys => answers.push(keys));
      http.expectOne(request => isHierarchy(request.url)).flush({ value: [] });
      expect(answers).toEqual([[]]);

      service.getHierarchyKeys('PET_TASK').subscribe(keys => answers.push(keys));
      http.expectNone(request => isHierarchy(request.url));
      expect(answers).toEqual([[], []]);
    });

    it('gives the keys in lower case, once each', () => {
      const answers: unknown[] = [];
      service.getHierarchyKeys('account').subscribe(keys => answers.push(keys));
      http.expectOne(request => isHierarchy(request.url)).flush({ value: [{ ReferencedAttribute: 'AccountId' }, { ReferencedAttribute: 'accountid' }] });
      expect(answers).toEqual([['accountid']]);
    });

    it('gives an error, not an empty list, when the request fails, and asks again for the next call', () => {
      const errors: unknown[] = [];
      service.getHierarchyKeys('account').subscribe({ error: error => errors.push(error) });
      http.expectOne(request => isHierarchy(request.url)).flush('boom', { status: 500, statusText: 'Server Error' });
      expect(errors.length).toBe(1);

      service.getHierarchyKeys('account').subscribe();
      http.expectOne(request => isHierarchy(request.url)).flush({ value: [] });
    });
  });

  describe('the date columns of an entity (PER-175)', () => {
    const isDateColumns = (url: string) => url.includes('.DateTimeAttributeMetadata?');

    it('keeps the answer that there is no date column, so the next call sends no request', () => {
      const answers: unknown[] = [];
      service.getDateColumns('pet_task').subscribe(columns => answers.push(columns));
      http.expectOne(request => isDateColumns(request.url)).flush({ value: [] });
      expect(answers).toEqual([{}]);

      service.getDateColumns('PET_TASK').subscribe(columns => answers.push(columns));
      http.expectNone(request => isDateColumns(request.url));
      expect(answers).toEqual([{}, {}]);
    });

    it('reads the format and the behavior of each column', () => {
      const answers: unknown[] = [];
      service.getDateColumns('contact').subscribe(columns => answers.push(columns));
      http.expectOne(request => isDateColumns(request.url)).flush({
        value: [{ LogicalName: 'birthdate', Format: 'DateOnly', DateTimeBehavior: { Value: 'DateOnly' } }]
      });
      expect(answers).toEqual([{ birthdate: { format: 'DateOnly', behavior: 'DateOnly' } }]);
    });

    it('gives an error, not an empty answer, when the request fails, and asks again for the next call', () => {
      const errors: unknown[] = [];
      service.getDateColumns('contact').subscribe({ error: error => errors.push(error) });
      http.expectOne(request => isDateColumns(request.url)).flush('boom', { status: 500, statusText: 'Server Error' });
      expect(errors.length).toBe(1);

      service.getDateColumns('contact').subscribe();
      http.expectOne(request => isDateColumns(request.url)).flush({ value: [] });
    });
  });

  it('does not let a late response to a cleared cache into the new one', () => {
    const cache = TestBed.inject(CacheStorageService);
    const first: AttributeModel[][] = [];
    service.getAttributes('account').subscribe(list => first.push(list));
    const stale = http.expectOne(request => isAttributes(request.url));

    cache.clear();
    const second: AttributeModel[][] = [];
    service.getAttributes('account').subscribe(list => second.push(list));
    const fresh = http.expectOne(request => isAttributes(request.url));

    stale.flush({ value: [{ LogicalName: 'old', DisplayName: {}, AttributeType: 'String', IsValidForForm: true }] });
    expect(second).toEqual([]);

    fresh.flush(attributes);
    expect(second[0][0].logicalName).toBe('name');

    // what is kept is the answer to the request that was sent after the clear
    const later: AttributeModel[][] = [];
    service.getAttributes('account').subscribe(list => later.push(list));
    http.expectNone(request => isAttributes(request.url));
    expect(later[0][0].logicalName).toBe('name');
  });

  it('gives an error to the caller instead of an empty list, and sends a new request for the next call', () => {
    const errors: unknown[] = [];
    const loading = new BehaviorSubject(false);
    service.getAttributes('account', loading).subscribe({ error: error => errors.push(error) });
    expect(loading.value).toBe(true);

    http.expectOne(request => isAttributes(request.url)).flush('boom', { status: 500, statusText: 'Server Error' });

    expect(errors.length).toBe(1);
    expect(loading.value).toBe(false);

    service.getAttributes('account').subscribe();
    http.expectOne(request => isAttributes(request.url)).flush(attributes);
  });

  it('waits silently for a required sign-in and sends the request again after it', () => {
    signedIn = false;
    const lists: AttributeModel[][] = [];
    const errors: unknown[] = [];
    const loading = new BehaviorSubject(false);
    service.getAttributes('account', loading).subscribe({ next: list => lists.push(list), error: error => errors.push(error) });

    expect(lists).toEqual([]);
    expect(errors).toEqual([]);
    expect(loading.value).toBe(false);

    signedIn = true;
    session.announceSignInCompleted();
    http.expectOne(request => isAttributes(request.url)).flush(attributes);

    expect(lists.length).toBe(1);
    expect(session.environment).toBe(environment);
  });

  it('keeps the spinner of one call independent of another call', () => {
    const cache = TestBed.inject(CacheStorageService);
    cache.setItem([], 'unused');

    const slow = new BehaviorSubject(false);
    const cached = new BehaviorSubject(false);
    service.getAttributes('account').subscribe();
    http.expectOne(request => isAttributes(request.url)).flush(attributes);

    service.getAttributes('contact', slow).subscribe();
    service.getAttributes('account', cached).subscribe();

    expect(slow.value).toBe(true);
    // a list found in the cache does not turn the other spinner off
    expect(cached.value).toBe(false);
    expect(slow.value).toBe(true);
    http.expectOne(request => isAttributes(request.url)).flush(attributes);
    expect(slow.value).toBe(false);
  });

  it('gives the empty value while there is no environment, and loads again when one is chosen', () => {
    session.setEnvironment(null);
    const lists: AttributeModel[][] = [];
    const loading = new BehaviorSubject(true);
    service.getAttributes('account', loading).subscribe(list => lists.push(list));

    expect(lists).toEqual([[]]);
    expect(loading.value).toBe(false);

    session.setEnvironment(environment);
    http.expectOne(request => isAttributes(request.url)).flush(attributes);
    expect(lists.length).toBe(2);
  });

  it('keeps nothing when the cache is off, and still sends equal concurrent requests once', () => {
    TestBed.inject(MetadataCacheSettingsService).setEnabled(false);
    service.getAttributes('account').subscribe();
    service.getAttributes('account').subscribe();
    http.expectOne(request => isAttributes(request.url)).flush(attributes);

    service.getAttributes('account').subscribe();
    http.expectOne(request => isAttributes(request.url)).flush(attributes);
  });

  it('reads a boolean option without a label as an empty text', () => {
    let values: unknown;
    TestBed.inject(BooleanEntityService).getBooleanValues('account', 'donotemail').subscribe(value => values = value);
    http.expectOne(() => true).flush({ TrueOption: { Value: 1, Label: {} }, FalseOption: { Value: 0, Label: { UserLocalizedLabel: { Label: 'No' } } } });

    expect(values).toEqual({ true: { value: 1, label: '' }, false: { value: 0, label: 'No' } });
  });
});
