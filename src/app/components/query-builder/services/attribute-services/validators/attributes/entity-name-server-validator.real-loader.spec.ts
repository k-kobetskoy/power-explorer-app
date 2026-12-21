import { HttpTestingController, TestRequest } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { BehaviorSubject, Subscription } from 'rxjs';
import { EnvironmentModel } from 'src/app/models/environment-model';
import { CacheStorageService } from 'src/app/services/data-sorage/cache-storage.service';
import { SessionStore } from 'src/app/services/session-store';
import { NodeAttribute } from '../../../../models/node-attribute';
import { ValidationResult } from '../../../../models/validation-result';
import { provideQueryBuilderTesting } from '../../../query-builder-test-providers';
import { EntityNameServerValidatorService } from './entity-name-server-validator.service';

// The stub-based spec next to this one cannot see how the real list stream (cache, shared request,
// switch on environment change) answers the validator. Here the loader, the entity service and the cache
// are real, and only the HTTP answers are scripted.
describe('EntityNameServerValidatorService with the real metadata loader (PER-157)', () => {
  const envA: EnvironmentModel = { url: 'https://env-a.crm.dynamics.com', apiUrl: 'https://env-a.crm.dynamics.com', friendlyName: 'A', urlName: 'env-a' };
  const envB: EnvironmentModel = { url: 'https://env-b.crm.dynamics.com', apiUrl: 'https://env-b.crm.dynamics.com', friendlyName: 'B', urlName: 'env-b' };

  const CHECKING: ValidationResult = { isValid: false, errors: [] };

  let http: HttpTestingController;
  let session: SessionStore;
  let cache: CacheStorageService;
  let validators: EntityNameServerValidatorService;
  let subscriptions: Subscription[];

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: provideQueryBuilderTesting() });
    http = TestBed.inject(HttpTestingController);
    session = TestBed.inject(SessionStore);
    cache = TestBed.inject(CacheStorageService);
    validators = TestBed.inject(EntityNameServerValidatorService);
    subscriptions = [];
  });

  afterEach(() => {
    subscriptions.forEach(subscription => subscription.unsubscribe());
    http.verify();
  });

  /** Starts a validator for an entity name attribute. `results` holds every answer it gave. */
  function validate(name: string) {
    const value$ = new BehaviorSubject<string>(name);
    const results: ValidationResult[] = [];
    subscriptions.push(validators.validate({ value$ } as unknown as NodeAttribute).subscribe(result => results.push(result)));
    return { value$, results, last: () => results[results.length - 1] };
  }

  const isEntityList = (environment: EnvironmentModel) => (request: { url: string }) =>
    request.url.startsWith(environment.url) && request.url.includes('/EntityDefinitions?');

  function expectListRequest(environment: EnvironmentModel): TestRequest {
    return http.expectOne(isEntityList(environment));
  }

  function expectNoListRequest(environment: EnvironmentModel): void {
    http.expectNone(isEntityList(environment));
  }

  function entityList(...logicalNames: string[]) {
    return { value: logicalNames.map(name => ({ LogicalName: name, DisplayName: {}, EntitySetName: `${name}s`, PrimaryIdAttribute: `${name}id` })) };
  }

  function fail(request: TestRequest): void {
    request.flush('boom', { status: 500, statusText: 'Server Error' });
  }

  it('says it could not check after a failed list, asks again only on a trigger, and is valid once the list loads', () => {
    session.setEnvironment(envA);
    const { value$, last } = validate('account');

    fail(expectListRequest(envA));
    expect(last().couldNotCheck).toBeTrue();
    expect(last().errors[0]).toContain('Could not check');
    expectNoListRequest(envA);

    value$.next('contact');
    fail(expectListRequest(envA));
    expect(last().couldNotCheck).toBeTrue();
    expectNoListRequest(envA);

    // The failed answer was not cached: Reload asks once, and a verdict of the old failure is not kept
    cache.reload();
    expect(last().couldNotCheck).toBeTrue();
    expectListRequest(envA).flush(entityList('contact'));
    expect(last().isValid).toBeTrue();
    expectNoListRequest(envA);
  });

  it('asks the new environment after a failed list, and leaves the old one alone', () => {
    session.setEnvironment(envA);
    const { last } = validate('account');
    fail(expectListRequest(envA));
    expect(last().couldNotCheck).toBeTrue();

    session.setEnvironment(envB);

    expectNoListRequest(envA);
    const requestB = expectListRequest(envB);
    expect(last().isValid).toBeFalse();
    expect(last().couldNotCheck).toBeTrue();
    requestB.flush(entityList('account'));
    expect(last().isValid).toBeTrue();
    expect(last().errors).toEqual([]);
  });

  it('does not let a late answer of the old environment replace the verdict of the new one', () => {
    session.setEnvironment(envA);
    const { results, last } = validate('account');
    const requestA = expectListRequest(envA);
    expect(results).toEqual([]);

    session.setEnvironment(envB);
    const requestB = expectListRequest(envB);
    requestB.flush(entityList('account'));
    expect(last().isValid).toBeTrue();

    // Environment A would not have had the entity: its answer must not turn B's verdict into an error
    requestA.flush(entityList('contact'));
    expect(last().isValid).toBeTrue();
    expect(last().errors).toEqual([]);
    expectNoListRequest(envA);
    expectNoListRequest(envB);
  });

  it('recovers from a failure in a new environment with Reload, once per Reload and without a loop', () => {
    session.setEnvironment(envA);
    const { last } = validate('account');
    expectListRequest(envA).flush(entityList('account'));
    expect(last().isValid).toBeTrue();

    session.setEnvironment(envB);
    expect(last()).toEqual(CHECKING);
    fail(expectListRequest(envB));
    expect(last().couldNotCheck).toBeTrue();
    expectNoListRequest(envB);

    cache.reload();
    expectListRequest(envB).flush(entityList('account'));
    expect(last().isValid).toBeTrue();
    expectNoListRequest(envB);

    cache.reload();
    expect(last()).toEqual(CHECKING);
    expectListRequest(envB).flush(entityList('account'));
    expect(last().isValid).toBeTrue();
    expectNoListRequest(envB);
    expectNoListRequest(envA);
  });

  it('is not left checking when the list comes from the cache or the environment goes away', () => {
    session.setEnvironment(envA);
    const first = validate('account');
    expectListRequest(envA).flush(entityList('account'));
    expect(first.last().isValid).toBeTrue();

    // Another validator in the same environment reads the cached list: no request, no waiting
    const second = validate('account');
    expectNoListRequest(envA);
    expect(second.last().isValid).toBeTrue();

    // Without an environment there is nothing to check against
    session.setEnvironment(null);
    expectNoListRequest(envA);
    expect(first.last().isValid).toBeTrue();
    expect(second.last().isValid).toBeTrue();

    // Coming back: the cache was dropped with the environment, so the list is asked for again
    session.setEnvironment(envA);
    expect(first.last()).toEqual(CHECKING);
    expectListRequest(envA).flush(entityList('account'));
    expect(first.last().isValid).toBeTrue();
    expect(second.last().isValid).toBeTrue();
  });
});
