import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, catchError, forkJoin, map, of, throwError } from 'rxjs';
import { API_ENDPOINTS } from 'src/app/config/api-endpoints';
import { PersonalViewRow, SystemViewRow, ViewsResponse } from 'src/app/models/incoming/view/view-response-model';
import { RequestNotSentError } from 'src/app/models/request-not-sent-error';
import { SessionStore } from 'src/app/services/session-store';
import { SYSTEM_VIEW_TYPES, ViewList, ViewModel, orderViews } from '../../open-view/view-list';
import { requestErrorText } from '../request-error-text';

// Dataverse writes the id of a system view into its query. It is not a part of the query, and Parse rejects it
const VIEW_ID_ATTRIBUTE = /(<fetch\b[^>]*?)\s+savedqueryid\s*=\s*(?:"[^"]*"|'[^']*')/;

export const isSignInRequired = (error: unknown): boolean => error instanceof RequestNotSentError && error.signInRequired;

/**
 * The saved views of the active environment. Nothing is cached, as a view can change at any time, and a sign-in that
 * is needed reaches the caller, which `MetadataLoader` would keep to itself.
 */
@Injectable()
export class ViewEntityService {
  private readonly http = inject(HttpClient);
  private readonly session = inject(SessionStore);

  /** A list that fails leaves the other one. Errors only when a sign-in is needed. */
  list(table: string): Observable<ViewList> {
    const url = this.session.environment!.url;

    return forkJoin([
      this.load<PersonalViewRow>(API_ENDPOINTS.views.personal.getResourceUrl(url, table), row => ({
        id: row.userqueryid, name: row.name ?? '', description: row.description ?? '', personal: true,
        queryType: row.querytype, isDefault: false
      })),
      this.load<SystemViewRow>(API_ENDPOINTS.views.system.getResourceUrl(url, table, SYSTEM_VIEW_TYPES), row => ({
        id: row.savedqueryid, name: row.name ?? '', description: row.description ?? '', personal: false,
        queryType: row.querytype, isDefault: !!row.isdefault
      }))
    ]).pipe(map(([personal, system]): ViewList => ({
      views: orderViews([...personal.views, ...system.views]),
      personalError: personal.error,
      systemError: system.error
    })));
  }

  /** The query the view has now, without the id of the view. */
  fetchXml(view: ViewModel): Observable<string> {
    const list = view.personal ? API_ENDPOINTS.views.personal : API_ENDPOINTS.views.system;

    return this.http.get<{ fetchxml?: string }>(list.getQueryUrl(this.session.environment!.url, view.id)).pipe(
      map(({ fetchxml }) => {
        if (!fetchxml) {
          throw new Error('The view has no query.');
        }
        return fetchxml.replace(VIEW_ID_ATTRIBUTE, '$1');
      }));
  }

  private load<R>(url: string, toView: (row: R) => ViewModel): Observable<{ views: ViewModel[], error?: string }> {
    return this.http.get<ViewsResponse<R>>(url).pipe(
      map(({ value }) => ({ views: value.map(toView), error: undefined as string | undefined })),
      catchError(error => {
        if (isSignInRequired(error)) {
          return throwError(() => error);
        }
        console.error('Error loading views:', error);
        return of({ views: [] as ViewModel[], error: requestErrorText(error) });
      }));
  }
}
