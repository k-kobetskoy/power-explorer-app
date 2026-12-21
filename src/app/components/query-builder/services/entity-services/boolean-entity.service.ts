import { Injectable, inject } from '@angular/core';
import { Observable, Subject } from 'rxjs';
import { API_ENDPOINTS } from 'src/app/config/api-endpoints';
import { BooleanModel } from 'src/app/models/incoming/boolean/boolean-model';
import { BooleanResponseModel } from 'src/app/models/incoming/boolean/boolean-response-model';
import { CacheKeys } from 'src/app/config/cache-keys';
import { MetadataLoader } from './abstract/metadata-loader';
import { userLabel } from './abstract/label';

@Injectable({ providedIn: 'root' })
export class BooleanEntityService {
  private readonly loader = inject(MetadataLoader);

  /** Emits when a list that failed to load is worth asking for again. */
  readonly changes$ = this.loader.changes$;

  getBooleanValues(entityLogicalName: string, attributeName: string, loading?: Subject<boolean>): Observable<BooleanModel | null> {
    return this.loader.load<BooleanResponseModel, BooleanModel | null>({
      kind: CacheKeys.BooleanValues,
      parts: [entityLogicalName, attributeName],
      url: envUrl => API_ENDPOINTS.boolean.getResourceUrl(envUrl, entityLogicalName, attributeName),
      map: response => ({
        true: { value: response.TrueOption.Value, label: userLabel(response.TrueOption.Label) },
        false: { value: response.FalseOption.Value, label: userLabel(response.FalseOption.Label) }
      }),
      empty: null,
      loading
    });
  }
}
