import { TestBed } from '@angular/core/testing';
import { provideHttpClient, withXhr } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { BehaviorSubject } from 'rxjs';
import { ACTIVE_ACCOUNT_MODEL, ACTIVE_ENVIRONMENT_MODEL } from 'src/app/models/tokens';
import { EntityModel } from 'src/app/models/incoming/environment/entity-model';
import { EntityEntityService } from './entity-entity.service';
import { ErrorDialogService } from 'src/app/services/error-dialog.service';
import { CacheStorageService } from 'src/app/services/data-sorage/cache-storage.service';

describe('EntityEntityService', () => {
  const envUrl = 'https://test.example.invalid';
  let service: EntityEntityService;
  let http: HttpTestingController;

  const response = {
    value: [
      { LogicalName: 'account', DisplayName: { UserLocalizedLabel: { Label: 'Account' } }, EntitySetName: 'accounts' },
      { LogicalName: 'contact', DisplayName: {}, EntitySetName: 'contacts' },
    ]
  };

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withXhr()),
        provideHttpClientTesting(),
        { provide: ACTIVE_ENVIRONMENT_MODEL, useValue: new BehaviorSubject({ url: envUrl, apiUrl: envUrl, friendlyName: 'Test', urlName: 'test' }) },
        { provide: ACTIVE_ACCOUNT_MODEL, useValue: new BehaviorSubject(null) },
      ]
    });
    service = TestBed.inject(EntityEntityService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  function isEntitiesRequest(url: string): boolean {
    return url.startsWith(`${envUrl}/api/data/v9.2/EntityDefinitions`);
  }

  it('shares one HTTP request between concurrent subscribers on a cold cache', () => {
    const results: EntityModel[][] = [];
    for (let i = 0; i < 5; i++) {
      service.getEntities().subscribe(entities => results.push(entities));
    }

    const requests = http.match(request => isEntitiesRequest(request.url));
    expect(requests.length).toBe(1);
    requests[0].flush(response);

    expect(results.length).toBe(5);
    expect(results.every(entities => entities.length === 2)).toBeTrue();
    expect(results[0][0]).toEqual({ logicalName: 'account', displayName: 'Account', entitySetName: 'accounts' });

    // Later subscribers are served from the cache
    let cached: EntityModel[];
    service.getEntities().subscribe(entities => cached = entities);
    http.expectNone(request => isEntitiesRequest(request.url));
    expect(cached.length).toBe(2);
  });

  it('does not keep a failed request: the next call sends a new one', () => {
    const errors: unknown[] = [];
    service.getEntities().subscribe({ error: error => errors.push(error) });
    service.getEntities().subscribe({ error: error => errors.push(error) });

    const failed = http.match(request => isEntitiesRequest(request.url));
    expect(failed.length).toBe(1);
    failed[0].flush('boom', { status: 500, statusText: 'Server Error' });
    expect(errors.length).toBe(2);

    let entities: EntityModel[];
    service.getEntities().subscribe(result => entities = result);
    const retry = http.match(request => isEntitiesRequest(request.url));
    expect(retry.length).toBe(1);
    retry[0].flush(response);
    expect(entities.length).toBe(2);
  });

  it('shows one dialog when the shared request gets no response', () => {
    const showError = spyOn(TestBed.inject(ErrorDialogService), 'showError');
    service.getEntities().subscribe({ error: () => undefined });
    service.getEntities().subscribe({ error: () => undefined });

    http.expectOne(request => isEntitiesRequest(request.url)).error(new ProgressEvent('error'));

    expect(showError).toHaveBeenCalledTimes(1);
  });

  it('shows the dialog once while retries keep getting no response', () => {
    const showError = spyOn(TestBed.inject(ErrorDialogService), 'showError');
    for (let i = 0; i < 3; i++) {
      service.getEntities().subscribe({ error: () => undefined });
      http.expectOne(request => isEntitiesRequest(request.url)).error(new ProgressEvent('error'));
    }

    expect(showError).toHaveBeenCalledTimes(1);
  });

  it('shows the dialog again only after the environment changes', () => {
    const showError = spyOn(TestBed.inject(ErrorDialogService), 'showError');
    const environment$ = TestBed.inject(ACTIVE_ENVIRONMENT_MODEL);
    const first = environment$.value;
    const other = { ...first, url: 'https://other.example.invalid' };
    const failRequest = () => {
      service.getEntities().subscribe({ error: () => undefined });
      http.expectOne(request => request.url.startsWith(environment$.value.url)).error(new ProgressEvent('error'));
    };

    failRequest();
    environment$.next({ ...first }); // published again, for example after a sign-in
    failRequest();
    expect(showError).toHaveBeenCalledTimes(1);

    environment$.next(other);
    failRequest();
    expect(showError).toHaveBeenCalledTimes(2);

    // Back to the first one, and the same environment again after a logout
    environment$.next(first);
    failRequest();
    environment$.next(null);
    environment$.next(first);
    failRequest();
    expect(showError).toHaveBeenCalledTimes(4);
  });

  it('emits an empty list without an environment and loads again after connecting', () => {
    const environment$ = TestBed.inject(ACTIVE_ENVIRONMENT_MODEL);
    const environment = environment$.value;
    let entities: EntityModel[];
    service.getEntities().subscribe(result => entities = result);
    http.expectOne(request => isEntitiesRequest(request.url)).flush(response);

    // a logout
    TestBed.inject(CacheStorageService).clear();
    environment$.next(null);
    expect(entities).toEqual([]);

    environment$.next(environment);
    http.expectOne(request => isEntitiesRequest(request.url)).flush(response);
    expect(entities.length).toBe(2);
  });

  it('does not cache a response that arrives after the cache was cleared', () => {
    service.getEntities().subscribe();
    const late = http.expectOne(request => isEntitiesRequest(request.url));

    TestBed.inject(CacheStorageService).clear();
    let entities: EntityModel[];
    service.getEntities().subscribe(result => entities = result);
    const fresh = http.expectOne(request => isEntitiesRequest(request.url));
    late.flush(response);
    expect(entities).toBeUndefined();

    fresh.flush({ value: [] });
    service.getEntities().subscribe(result => entities = result);
    expect(entities).toEqual([]);
  });

  it('shows no dialog when the environment answers with an error', () => {
    const showError = spyOn(TestBed.inject(ErrorDialogService), 'showError');
    service.getEntities().subscribe({ error: () => undefined });

    http.expectOne(request => isEntitiesRequest(request.url)).flush('boom', { status: 500, statusText: 'Server Error' });

    expect(showError).not.toHaveBeenCalled();
  });
});
