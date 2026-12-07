import { HTTP_INTERCEPTORS, HttpClient, provideHttpClient, withInterceptorsFromDi, withXhr } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { BehaviorSubject, NEVER } from 'rxjs';
import { EnvironmentModel } from '../models/environment-model';
import { ACTIVE_ACCOUNT_MODEL, ACTIVE_ENVIRONMENT_MODEL } from '../models/tokens';
import { AuthProvider, TokenResult } from '../platform/auth-provider';
import { ConnectionStore } from '../platform/connection-store';
import { AuthHttpInterceptor } from './auth-http-interceptor.service';
import { ErrorDialogService } from './error-dialog.service';
import { NotificationService } from './notification.service';

// The interceptor and DesktopAuthService run against a fake platform: no window.electron anywhere
describe('AuthHttpInterceptor with a fake AuthProvider', () => {
  const environment = {
    url: 'https://org.crm.dynamics.com',
    apiUrl: 'https://org.api.crm.dynamics.com',
    friendlyName: 'Test',
    urlName: 'org'
  };
  const API_URL = `${environment.url}/api/data/v9.2/accounts`;

  let getToken: jasmine.Spy<(environment: EnvironmentModel) => Promise<TokenResult>>;
  let client: HttpClient;
  let http: HttpTestingController;

  beforeEach(() => {
    getToken = jasmine.createSpy('getToken').and.resolveTo({ success: true, accessToken: 'fake-token' });

    TestBed.configureTestingModule({
      providers: [
        { provide: HTTP_INTERCEPTORS, useClass: AuthHttpInterceptor, multi: true },
        provideHttpClient(withXhr(), withInterceptorsFromDi()),
        provideHttpClientTesting(),
        { provide: ACTIVE_ENVIRONMENT_MODEL, useValue: new BehaviorSubject<EnvironmentModel>(environment) },
        { provide: ACTIVE_ACCOUNT_MODEL, useValue: new BehaviorSubject(null) },
        { provide: AuthProvider, useValue: { getToken, activeAccountChanged$: NEVER } },
        { provide: ConnectionStore, useValue: { activeChanged$: NEVER } },
        { provide: ErrorDialogService, useValue: jasmine.createSpyObj('ErrorDialogService', ['showError']) },
        { provide: NotificationService, useValue: jasmine.createSpyObj('NotificationService', ['showSuccess', 'showError', 'showInfo']) }
      ]
    });
    client = TestBed.inject(HttpClient);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('sends the Bearer token the provider returns', async () => {
    client.get(API_URL).subscribe();
    await Promise.resolve();
    await Promise.resolve();

    const request = http.expectOne(API_URL).request;

    expect(getToken).toHaveBeenCalledOnceWith(environment);
    expect(request.headers.get('Authorization')).toBe('Bearer fake-token');
  });

  it('does not send the request when the provider has no token', async () => {
    getToken.and.resolveTo({ success: false, error: 'No token' });
    let message: string;
    client.get(API_URL).subscribe({ error: error => message = error.message });
    await new Promise(resolve => setTimeout(resolve));

    http.expectNone(API_URL);
    expect(message).toBe('No token');
  });
});
