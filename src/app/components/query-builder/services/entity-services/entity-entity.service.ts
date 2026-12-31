import { Injectable, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { HttpErrorResponse } from '@angular/common/http';
import { Observable, Subject, distinctUntilChanged, map } from 'rxjs';
import { EntityDefinitionsResponseModel } from 'src/app/models/incoming/environment/entity-definitions-response-model';
import { EntityModel } from 'src/app/models/incoming/environment/entity-model';
import { CacheKeys } from 'src/app/config/cache-keys';
import { API_ENDPOINTS } from 'src/app/config/api-endpoints';
import { MetadataLoader } from './abstract/metadata-loader';
import { ErrorDialogService } from 'src/app/services/error-dialog.service';
import { SessionStore } from 'src/app/services/session-store';
import { userLabel } from './abstract/label';

@Injectable()
export class EntityEntityService {
  private readonly loader = inject(MetadataLoader);

  /** Emits when a list that failed to load is worth asking for again. */
  readonly changes$ = this.loader.changes$;
  private readonly errorDialogService = inject(ErrorDialogService);

  // The environment whose silence the user already knows about
  private reportedEnvUrl: string | null = null;

  constructor() {
    inject(SessionStore).environment$.pipe(
      map(environment => environment?.url),
      distinctUntilChanged(),
      takeUntilDestroyed()
    ).subscribe(() => this.reportedEnvUrl = null);
  }

  /** Without an environment the metadata streams are empty, which says nothing about a name being wrong. */
  get hasActiveEnvironment(): boolean {
    return this.loader.hasActiveEnvironment;
  }

  /** `loading` is the spinner of this call, see `MetadataRequest.loading`. */
  getEntities(loading?: Subject<boolean>): Observable<EntityModel[]> {
    return this.loader.load<EntityDefinitionsResponseModel, EntityModel[]>({
      kind: CacheKeys.Entities,
      url: envUrl => API_ENDPOINTS.entities.getResourceUrl(envUrl),
      map: ({ value }) => value.map((table): EntityModel => ({
        logicalName: table.LogicalName,
        displayName: userLabel(table.DisplayName),
        entitySetName: table.EntitySetName,
        primaryIdAttribute: table.PrimaryIdAttribute,
        ...(table.PrimaryNameAttribute && { primaryNameAttribute: table.PrimaryNameAttribute })
      })),
      empty: [],
      loading,
      onError: (error, envUrl) => this.reportNoResponse(error, envUrl)
    });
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
      }, { kind: 'failed', reason: 'Metadata could not be loaded' });
    }
  }
}