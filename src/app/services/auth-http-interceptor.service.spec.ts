import type { MockedObject } from 'vitest';
import { SessionStore } from 'src/app/services/session-store';
import { sessionOf } from 'src/app/services/session-store.testing';
import { HttpClient, HttpErrorResponse, provideHttpClient, withFetch, withInterceptors, withXhr } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { BehaviorSubject, firstValueFrom, of } from 'rxjs';
import { EnvironmentModel } from '../models/environment-model';
import { RequestNotSentError } from '../models/request-not-sent-error';
import { SessionService } from './session.service';
import { authHttpInterceptor } from './auth-http-interceptor.service';

describe('AuthHttpInterceptor', () => {
  const environment = {
    url: 'https://org.crm.dynamics.com',
    apiUrl: 'https://org.api.crm.dynamics.com',
    friendlyName: 'Test',
    urlName: 'org'
  };
  const API_URL = `${environment.url}/api/data/v9.2/accounts`;

  let session: SessionStore;
  let auth: MockedObject<SessionService>;
  let client: HttpClient;
  let http: HttpTestingController;

  beforeEach(() => {
    session = sessionOf(environment);
    auth = {
      getToken: vi.fn().mockName('SessionService.getToken'),
      offerSignIn: vi.fn().mockName('SessionService.offerSignIn')
    } as unknown as MockedObject<SessionService>;
    auth.getToken.mockReturnValue(of({ success: true, accessToken: 'test-token' }));

    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withXhr(), withInterceptors([authHttpInterceptor])),
        provideHttpClientTesting(),
        { provide: SessionStore, useValue: session },
        { provide: SessionService, useValue: auth }
      ]
    });
    client = TestBed.inject(HttpClient);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  /** Requests a URL that must not leave the app and returns the error the caller gets. */
  const blockedError = (url: string): RequestNotSentError => {
    let received!: RequestNotSentError;
    client.get(url).subscribe({ error: error => received = error });
    http.expectNone(url);
    return received;
  };

  [API_URL, `${environment.apiUrl}/api/data/v9.2/accounts`].forEach(url => {
    it(`attaches the token to ${url}`, () => {
      client.get(url).subscribe();

      expect(http.expectOne(url).request.headers.get('Authorization')).toBe('Bearer test-token');
    });

    it(`keeps the answer of ${url} out of the HTTP cache`, () => {
      client.get(url).subscribe();

      expect(http.expectOne(url).request.cache).toBe('no-store');
    });
  });

  ['assets/configuration.json', 'https://example.com/styles.css', 'https://example.com/?next=/api/data/'].forEach(url => {
    it(`leaves ${url} alone`, () => {
      client.get(url).subscribe();

      const { request } = http.expectOne(url);
      expect(request.headers.has('Authorization')).toBe(false);
      expect(request.cache).toBeUndefined();
      expect(auth.getToken).not.toHaveBeenCalled();
    });
  });

  it('does not send an API request to another origin', () => {
    expect(blockedError('https://other.crm.dynamics.com/api/data/v9.2/accounts')).toBeInstanceOf(RequestNotSentError);
    expect(auth.getToken).not.toHaveBeenCalled();
  });

  it('does not send an API request when there is no active environment', () => {
    session.setEnvironment(null);

    expect(blockedError(API_URL)).toBeInstanceOf(RequestNotSentError);
    expect(auth.getToken).not.toHaveBeenCalled();
  });

  it('offers to sign in instead of sending when a sign-in is required', () => {
    auth.getToken.mockReturnValue(of({ success: false, loginRequired: true }));

    expect(blockedError(API_URL).signInRequired).toBe(true);
    expect(auth.offerSignIn).toHaveBeenCalledExactlyOnceWith(environment);
  });

  it('reports a token failure without offering to sign in', () => {
    auth.getToken.mockReturnValue(of({ success: false, error: 'No network' }));

    const error = blockedError(API_URL);

    expect(error.message).toBe('No network');
    expect(error.signInRequired).toBe(false);
    expect(auth.offerSignIn).not.toHaveBeenCalled();
  });

  describe('over FetchBackend', () => {
    beforeEach(() => {
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [
          provideHttpClient(withFetch(), withInterceptors([authHttpInterceptor])),
          { provide: SessionStore, useValue: session },
          { provide: SessionService, useValue: auth }
        ]
      });
      client = TestBed.inject(HttpClient);
    });

    const failure = (): Promise<HttpErrorResponse> => firstValueFrom(client.get(API_URL)).then(
      () => { throw new Error('The request was expected to fail'); },
      (error: HttpErrorResponse) => error
    );

    const brokenBody = () => new ReadableStream({ start: controller => controller.error(new TypeError('network error')) });

    it('tells fetch not to store the answer', async () => {
      const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}'));

      await firstValueFrom(client.get(API_URL));

      expect(fetch.mock.calls[0][1]?.cache).toBe('no-store');
    });

    [
      { name: 'no answer comes', answer: () => Promise.reject(new TypeError('Failed to fetch')) },
      { name: 'the connection breaks in the middle of the answer', answer: () => Promise.resolve(new Response(brokenBody())) }
    ].forEach(({ name, answer }) => {
      it(`names the address and "0 Unknown Error" when ${name}`, async () => {
        vi.spyOn(globalThis, 'fetch').mockImplementation(answer);

        const error = await failure();

        expect(error.status).toBe(0);
        expect(error.message).toBe(`Http failure response for ${API_URL}: 0 Unknown Error`);
      });
    });

    it('leaves an error answer of Dataverse as it is', async () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValue(
        new Response('{"error":{"code":"0x1","message":"Throttled"}}', { status: 429, statusText: 'Too Many Requests' }));

      const error = await failure();

      expect(error.status).toBe(429);
      expect(error.error.error.message).toBe('Throttled');
    });
  });
});
