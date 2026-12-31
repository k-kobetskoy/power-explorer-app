import { SessionStore } from 'src/app/services/session-store';
import { sessionOf } from 'src/app/services/session-store.testing';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient, withXhr } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { BehaviorSubject, NEVER, Subject } from 'rxjs';
import { EnvironmentModel } from 'src/app/models/environment-model';
import { EntityModel } from 'src/app/models/incoming/environment/entity-model';
import { EntityEntityService } from 'src/app/components/query-builder/services/entity-services/entity-entity.service';
import { BooleanEntityService } from 'src/app/components/query-builder/services/entity-services/boolean-entity.service';
import { CacheStorageService } from './data-sorage/cache-storage.service';
import { METADATA_CACHE_STORAGE_KEY, MetadataCacheSettingsService } from './metadata-cache-settings.service';
import { SessionService } from './session.service';
import { AuthProvider } from '../platform/auth-provider';
import { ConnectionStore, SessionEnvironment } from '../platform/connection-store';
import { FIRST_SESSION_ID } from '../../../shared/sessions';
import { ErrorDialogService } from './error-dialog.service';
import { NotificationService } from './notification.service';

const envUrl = 'https://one.crm.dynamics.com';
const environment = (name: string, url = `https://${name}.crm.dynamics.com`): EnvironmentModel =>
  ({ url, apiUrl: url.replace('.crm.', '.api.crm.'), friendlyName: name, urlName: name });

function entitiesResponse(name: string) {
  return { value: [{ LogicalName: name, DisplayName: {}, EntitySetName: `${name}s` }] };
}

const isEntities = (url: string) => url.includes('/EntityDefinitions') && !url.includes('Attributes');

describe('metadata cache', () => {
  let http: HttpTestingController;
  let session: SessionStore;

  function setUp(extra: any[] = []) {
    session = sessionOf(environment('one'));
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withXhr()),
        provideHttpClientTesting(),
        { provide: SessionStore, useValue: session },
        { provide: ErrorDialogService, useValue: { showError: () => { } } },
        ...extra
      ]
    });
    http = TestBed.inject(HttpTestingController);
  }

  beforeEach(() => localStorage.removeItem(METADATA_CACHE_STORAGE_KEY));
  afterEach(() => {
    localStorage.removeItem(METADATA_CACHE_STORAGE_KEY);
    http.verify();
  });

  describe('settings', () => {
    it('is on by default', () => {
      setUp();
      expect(TestBed.inject(MetadataCacheSettingsService).enabled).toBe(true);
    });

    it('reads the stored choice and stores a new one', () => {
      localStorage.setItem(METADATA_CACHE_STORAGE_KEY, 'false');
      setUp();
      const settings = TestBed.inject(MetadataCacheSettingsService);
      expect(settings.enabled).toBe(false);

      settings.setEnabled(true);
      expect(localStorage.getItem(METADATA_CACHE_STORAGE_KEY)).toBe('true');
    });
  });

  describe('reload', () => {
    it('sends a new request and gives the new value to a consumer that is already subscribed', () => {
      setUp();
      const service = TestBed.inject(EntityEntityService);
      const cache = TestBed.inject(CacheStorageService);
      const seen: EntityModel[][] = [];
      service.getEntities().subscribe(entities => seen.push(entities));

      http.expectOne(r => isEntities(r.url)).flush(entitiesResponse('account'));
      expect(seen.length).toBe(1);

      cache.reload();
      http.expectOne(r => isEntities(r.url)).flush(entitiesResponse('newtable'));

      expect(seen.length).toBe(2);
      expect(seen[1][0].logicalName).toBe('newtable');
    });

    it('does not publish the environment again', () => {
      setUp();
      const published: (EnvironmentModel | null)[] = [];
      session.environment$.subscribe(value => published.push(value));
      TestBed.inject(CacheStorageService).reload();
      expect(published.length).toBe(1);
    });

    it('counts the requests in flight until the answer arrives', () => {
      setUp();
      const service = TestBed.inject(EntityEntityService);
      const cache = TestBed.inject(CacheStorageService);
      service.getEntities().subscribe();
      expect(cache.pending).toBe(1);

      http.expectOne(r => isEntities(r.url)).flush(entitiesResponse('account'));
      expect(cache.pending).toBe(0);
    });

    it('keeps the value of a request that was sent before the reload out of the cache', () => {
      setUp();
      const service = TestBed.inject(BooleanEntityService);
      const cache = TestBed.inject(CacheStorageService);
      service.getBooleanValues('account', 'donotemail').subscribe();
      const stale = http.expectOne(r => r.url.includes('donotemail'));

      cache.reload();
      const fresh = http.expectOne(r => r.url.includes('donotemail'));
      const answer = { TrueOption: { Value: 1, Label: { UserLocalizedLabel: { Label: 'Yes' } } }, FalseOption: { Value: 0, Label: { UserLocalizedLabel: { Label: 'No' } } } };
      fresh.flush(answer);
      stale.flush(answer);

      service.getBooleanValues('account', 'donotemail').subscribe();
      http.expectNone(r => r.url.includes('donotemail'));
    });
  });

  describe('without the cache', () => {
    beforeEach(() => localStorage.setItem(METADATA_CACHE_STORAGE_KEY, 'false'));

    it('sends a request on every call and keeps nothing', () => {
      setUp();
      const service = TestBed.inject(EntityEntityService);

      service.getEntities().subscribe();
      http.expectOne(r => isEntities(r.url)).flush(entitiesResponse('account'));

      service.getEntities().subscribe();
      http.expectOne(r => isEntities(r.url)).flush(entitiesResponse('account'));
    });

    it('sends equal concurrent requests once', () => {
      setUp();
      const service = TestBed.inject(EntityEntityService);
      const results: EntityModel[][] = [];
      for (let i = 0; i < 3; i++) {
        service.getEntities().subscribe(entities => results.push(entities));
      }

      http.expectOne(r => isEntities(r.url)).flush(entitiesResponse('account'));
      expect(results.length).toBe(3);
    });

    it('sends equal concurrent requests of the other services once', () => {
      setUp();
      const service = TestBed.inject(BooleanEntityService);
      for (let i = 0; i < 3; i++) {
        service.getBooleanValues('account', 'donotemail').subscribe();
      }
      expect(http.match(r => r.url.includes('donotemail')).length).toBe(1);
    });
  });

  describe('environment switch', () => {
    let activeChanged$: Subject<SessionEnvironment>;

    function setUpAuth() {
      activeChanged$ = new Subject<SessionEnvironment>();
      setUp([
        { provide: AuthProvider, useValue: { activeAccountChanged$: NEVER, signInCompleted$: NEVER } },
        { provide: ConnectionStore, useValue: { activeChanged$ } },
        { provide: NotificationService, useValue: {
            showInfo: vi.fn().mockName('NotificationService.showInfo')
          } }
      ]);
      TestBed.inject(SessionService);
      const cache = TestBed.inject(CacheStorageService);
      cache.setItem(['kept'], 'key');
      return cache;
    }

    it('clears the cache when another environment becomes active', () => {
      const cache = setUpAuth();
      activeChanged$.next({ sessionId: FIRST_SESSION_ID, environment: environment('two') });
      expect(cache.getItem('key').value).toBeNull();
    });

    it('keeps the cache when the same environment is published again', () => {
      const cache = setUpAuth();
      activeChanged$.next({ sessionId: FIRST_SESSION_ID, environment: { ...environment('one'), friendlyName: 'Renamed' } });
      expect(cache.getItem('key').value).toEqual(['kept']);
    });
  });
});
