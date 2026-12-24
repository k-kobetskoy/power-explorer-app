import type { Mock } from 'vitest';
import { SessionStore } from 'src/app/services/session-store';
import { sessionOf } from 'src/app/services/session-store.testing';
import { HttpClient, provideHttpClient, withInterceptors, withXhr } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { BehaviorSubject, NEVER } from 'rxjs';
import { FIRST_SESSION_ID } from '../../../shared/sessions';
import { EnvironmentModel } from '../models/environment-model';
import { AuthProvider, TokenResult } from '../platform/auth-provider';
import { ConnectionStore } from '../platform/connection-store';
import { authHttpInterceptor } from './auth-http-interceptor.service';
import { ErrorDialogService } from './error-dialog.service';
import { NotificationService } from './notification.service';

// The interceptor and SessionService run against a fake platform: no window.electron anywhere
describe('AuthHttpInterceptor with a fake AuthProvider', () => {
  const environment = {
    url: 'https://org.crm.dynamics.com',
    apiUrl: 'https://org.api.crm.dynamics.com',
    friendlyName: 'Test',
    urlName: 'org'
  };
  const API_URL = `${environment.url}/api/data/v9.2/accounts`;

  let getToken: Mock<(sessionId: string, environment: EnvironmentModel) => Promise<TokenResult>>;
  let client: HttpClient;
  let http: HttpTestingController;

  beforeEach(() => {
    getToken = vi.fn().mockName('getToken').mockResolvedValue({ success: true, accessToken: 'fake-token' });

    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withXhr(), withInterceptors([authHttpInterceptor])),
        provideHttpClientTesting(),
        { provide: SessionStore, useValue: sessionOf(environment) },
        { provide: AuthProvider, useValue: { getToken, activeAccountChanged$: NEVER, signInCompleted$: NEVER } },
        { provide: ConnectionStore, useValue: { activeChanged$: NEVER } },
        { provide: ErrorDialogService, useValue: {
            showError: vi.fn().mockName('ErrorDialogService.showError')
          } },
        { provide: NotificationService, useValue: {
            showSuccess: vi.fn().mockName('NotificationService.showSuccess'),
            showError: vi.fn().mockName('NotificationService.showError'),
            showInfo: vi.fn().mockName('NotificationService.showInfo')
          } }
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

    expect(getToken).toHaveBeenCalledExactlyOnceWith(FIRST_SESSION_ID, environment);
    expect(request.headers.get('Authorization')).toBe('Bearer fake-token');
  });

  it('does not send the request when the provider has no token', async () => {
    getToken.mockResolvedValue({ success: false, error: 'No token' });
    let message!: string;
    client.get(API_URL).subscribe({ error: error => message = error.message });
    await new Promise(resolve => setTimeout(resolve));

    http.expectNone(API_URL);
    expect(message).toBe('No token');
  });
});
