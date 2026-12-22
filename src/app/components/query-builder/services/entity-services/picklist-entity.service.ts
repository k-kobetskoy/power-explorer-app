import { Injectable, inject } from '@angular/core';
import { Observable, Subject } from 'rxjs';
import { API_ENDPOINTS } from 'src/app/config/api-endpoints';
import { PicklistResponseModel } from 'src/app/models/incoming/picklist/picklist-response-model';
import { PicklistModel } from 'src/app/models/incoming/picklist/picklist-model';
import { CacheKeys } from 'src/app/config/cache-keys';
import { MetadataLoader } from './abstract/metadata-loader';
import { userLabel } from './abstract/label';

@Injectable({ providedIn: 'root' })
export class PicklistEntityService {
  private readonly loader = inject(MetadataLoader);

  /** Emits when a list that failed to load is worth asking for again. */
  readonly changes$ = this.loader.changes$;

  getOptions(entityLogicalName: string, attributeName: string, attributeType: string, loading?: Subject<boolean>): Observable<PicklistModel[]> {
    return this.loader.load<PicklistResponseModel, PicklistModel[]>({
      kind: CacheKeys.Options,
      parts: [entityLogicalName, attributeName],
      url: envUrl => API_ENDPOINTS.picklist.getResourceUrl(envUrl, entityLogicalName, attributeName, attributeType),
      map: picklistOptions,
      empty: [],
      loading
    });
  }
}

/** Options of a local choice, else of a global one, else none. Reads a missing body or set as empty. */
export function picklistOptions(response: PicklistResponseModel | null): PicklistModel[] {
  const localOptions = response?.OptionSet?.Options;
  const options = localOptions?.length ? localOptions : response?.GlobalOptionSet?.Options;
  return (options?.length ? options : []).map(({ Value, Label }): PicklistModel => ({ value: Value, label: userLabel(Label) }));
}
