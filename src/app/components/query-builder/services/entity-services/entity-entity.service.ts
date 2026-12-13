import { Injectable, inject } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { Observable, map, tap, switchMap, of, shareReplay, distinctUntilChanged, BehaviorSubject, finalize } from 'rxjs';
import { EntityDefinitionsResponseModel } from 'src/app/models/incoming/environment/entity-definitions-response-model';
import { EntityModel } from 'src/app/models/incoming/environment/entity-model';
import { CacheKeys } from 'src/app/config/cache-keys';
import { API_ENDPOINTS } from 'src/app/config/api-endpoints';
import { BaseRequestService } from 'src/app/components/query-builder/services/entity-services/abstract/base-request.service'
import { ErrorDialogService } from 'src/app/services/error-dialog.service';

@Injectable({ providedIn: 'root' })
export class EntityEntityService extends BaseRequestService {

  constructor() { 
    super(); 
    this.activeEnvironmentUrlSubject$.pipe(
      map(environment => environment?.url),
      distinctUntilChanged()
    ).subscribe(() => this.reportedEnvUrl = null);
  }

  getEntitiesIsLoading$: BehaviorSubject<boolean> = new BehaviorSubject<boolean>(false);

  // Requests in flight per cache entry, shared by concurrent subscribers on a cold cache. Keyed by the
  // entry, not its name: after the cache is cleared a new request is sent and a late response to the old
  // one does not get into the cache
  private inFlightRequests = new WeakMap<BehaviorSubject<EntityModel[]>, Observable<EntityModel[]>>();

  private errorDialogService = inject(ErrorDialogService);

  // The environment whose silence the user already knows about
  private reportedEnvUrl: string | null = null;

  getEntities(isLoading: boolean = false): Observable<EntityModel[]> {
    if (isLoading) {
      this.getEntitiesIsLoading$.next(true);
    }
    
    // Handle the case where activeEnvironmentUrl$ might not be properly initialized yet
    if (!this.activeEnvironmentUrl$) {
      console.warn('Active environment URL is not available yet. Waiting for initialization.');
      return of([]);
    }
    
    return this.activeEnvironmentUrl$.pipe(
      switchMap(envUrl => {
        if (!envUrl) {
          isLoading ? this.getEntitiesIsLoading$.next(false) : null;
          return of([]);
        }

        const key = `${this.prepareEnvUrl(envUrl)}_${CacheKeys.Entities}`;
        const entities$ = this.cacheService.getItem<EntityModel[]>(key);

        if (entities$.value) {
          isLoading ? this.getEntitiesIsLoading$.next(false) : null;
          return entities$.asObservable();
        }

        isLoading ? this.getEntitiesIsLoading$.next(true) : null;
        return this.getInFlightRequest(entities$, envUrl).pipe(
          this.waitForSignIn(this.getEntitiesIsLoading$),
          tap(() => isLoading ? this.getEntitiesIsLoading$.next(false) : null)
        );
      })
    );
  }

  private getInFlightRequest(cached$: BehaviorSubject<EntityModel[]>, envUrl: string): Observable<EntityModel[]> {
    if (!this.inFlightRequests.has(cached$)) {
      const url = API_ENDPOINTS.entities.getResourceUrl(envUrl as string);

      this.inFlightRequests.set(cached$, this.httpClient.get<EntityDefinitionsResponseModel>(url).pipe(
        this.track(),
        map(({ value }) => value.map(({
          LogicalName: logicalName,
          DisplayName: { UserLocalizedLabel } = {},
          EntitySetName: entitySetName
        }) => ({
          logicalName,
          displayName: UserLocalizedLabel ? UserLocalizedLabel.Label : '',
          entitySetName
        }))),
        tap({
          next: data => cached$.next(data),
          error: error => this.reportNoResponse(error, envUrl)
        }),
        // Success is cached above; on error nothing is kept, so the next call sends a new request
        finalize(() => this.inFlightRequests.delete(cached$)),
        shareReplay({ bufferSize: 1, refCount: false })
      ));
    }

    return this.inFlightRequests.get(cached$);
  }

  // Nothing works without the entity list, and the forms only show it empty. Status 0 means the page
  // got no response it may read: no connection, or the server refused the request under CORS.
  // Every change of an entity name retries, so one dialog until the environment changes; once the
  // list loads it is cached and no request is left to fail
  private reportNoResponse(error: unknown, envUrl: string): void {
    if (error instanceof HttpErrorResponse && error.status === 0 && this.reportedEnvUrl !== envUrl) {
      this.reportedEnvUrl = envUrl;
      this.errorDialogService.showError({
        title: 'Could Not Load Entities',
        message: 'No response from the environment',
        details: 'Check the network connection. If it works, the environment may be refusing requests from this app (CORS): see the developer console.'
      });
    }
  }

  getEntityByLogicalName(logicalName: string): Observable<EntityModel | null> {
    return this.getEntities().pipe(
      map(entities => entities.find(entity => entity.logicalName === logicalName) || null),
      shareReplay(1)
    );
  }
}