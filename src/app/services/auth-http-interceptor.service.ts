import { inject } from '@angular/core';
import { HttpInterceptorFn } from '@angular/common/http';
import { throwError } from 'rxjs';
import { switchMap } from 'rxjs/operators';
import { SessionService } from './session.service';
import { SessionStore } from './session-store';
import { RequestNotSentError } from '../models/request-not-sent-error';
import { isEnvironmentOrigin } from './environment-url';

const DATAVERSE_API_PATH = /\/api\/(data|crm)\//;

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

      // Clone the request and add the authorization header
      const authReq = req.clone({
        setHeaders: {
          Authorization: `Bearer ${response.accessToken}`
        }
      });

      return next(authReq);
    })
  );
};
