import { Injectable, inject } from '@angular/core';
import { Observable, Subject } from 'rxjs';
import { API_ENDPOINTS } from 'src/app/config/api-endpoints';
import { StateResponseModel, StateModel } from 'src/app/models/incoming/status/state-response-model';
import { CacheKeys } from 'src/app/config/cache-keys';
import { MetadataLoader } from './abstract/metadata-loader';
import { userLabel } from './abstract/label';

@Injectable()
export class StatusEntityService {
  private readonly loader = inject(MetadataLoader);

  /** Emits when a list that failed to load is worth asking for again. */
  readonly changes$ = this.loader.changes$;

  getStateOrStatusCodeValues(entityLogicalName: string, stateOrStatusCodeName: string, loading?: Subject<boolean>): Observable<StateModel[]> {
    const endpoint = stateOrStatusCodeName === 'statecode' ? API_ENDPOINTS.statecode : API_ENDPOINTS.statuscode;

    return this.loader.load<StateResponseModel, StateModel[]>({
      kind: CacheKeys.StateStatus,
      parts: [entityLogicalName, stateOrStatusCodeName],
      url: envUrl => endpoint.getResourceUrl(envUrl, entityLogicalName, stateOrStatusCodeName),
      map: ({ Options }) => Options.map(({ Value, Label, State }): StateModel =>
        ({ value: Value, label: userLabel(Label), ...(State !== undefined && { state: State }) })),
      empty: [],
      loading
    });
  }
}
