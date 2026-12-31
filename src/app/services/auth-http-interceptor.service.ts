import { inject } from '@angular/core';
import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { throwError } from 'rxjs';
import { catchError, switchMap } from 'rxjs/operators';
import { SessionService } from './session.service';
import { SessionStore } from './session-store';
import { RequestNotSentError } from '../models/request-not-sent-error';
import { isEnvironmentOrigin } from './environment-url';

const DATAVERSE_API_PATH = /\/api\/(data|crm)\//;

// Users read this message. Without an answer FetchBackend words it "0 undefined", sometimes without the address
function withNoAnswerText(error: unknown, url: string): unknown {
  return error instanceof HttpErrorResponse && error.status === 0
    ? new HttpErrorResponse({ error: error.error, status: 0, statusText: 'Unknown Error', url })
    : error;
}

function parseUrl(url: string): URL | null {
  try {
    return new URL(url);
  } catch {
    return null; // relative address: an asset of the app itself
  }
}

export const authHttpInterceptor: HttpInterceptorFn = (req, next) => {
  const session = inject(SessionStore);
  const authService = inject(SessionService);
  const url = parseUrl(req.url);

  // Skip non-secure endpoints or non-API endpoints
  if (url?.protocol !== 'https:' || !DATAVERSE_API_PATH.test(url.pathname)) {
    return next(req);
  }

  // The token goes to the active environment only
  const environment = session.environment;
  if (!environment || !isEnvironmentOrigin(url.origin, environment)) {
    return throwError(() => new RequestNotSentError('The request does not target the active environment'));
  }

  // Get the token from the platform auth provider
  return authService.getToken(environment).pipe(
    switchMap(response => {
      if (response.loginRequired) {
        authService.offerSignIn(environment);
        return throwError(() => new RequestNotSentError('Sign in is required to access this environment', true));
      }

      if (!response.success || !response.accessToken) {
        return throwError(() => new RequestNotSentError(response.error || 'Could not get an access token'));
      }

      // Clone the request and add the authorization header.
      // no-store keeps the answer and its address (the query) off the disk. It works only with withFetch()
      const authReq = req.clone({
        setHeaders: {
          Authorization: `Bearer ${response.accessToken}`
        },
        cache: 'no-store'
      });

      return next(authReq).pipe(
        catchError(error => throwError(() => withNoAnswerText(error, authReq.urlWithParams)))
      );
    })
  );
};
