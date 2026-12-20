import { Injectable, inject } from '@angular/core';
import { Observable, Subject } from 'rxjs';
import { API_ENDPOINTS } from 'src/app/config/api-endpoints';
import { AttributeModel } from 'src/app/models/incoming/attrubute/attribute-model';
import { AttributeDefinitionModel } from 'src/app/models/incoming/attrubute/attribute-definition-model';
import { AttributeResponseModel } from 'src/app/models/incoming/attrubute/attribute-response-model';
import { CacheKeys } from 'src/app/config/cache-keys';
import { MetadataLoader } from './abstract/metadata-loader';
import { userLabel } from './abstract/label';

@Injectable({ providedIn: 'root' })
export class AttributeEntityService {
  private readonly loader = inject(MetadataLoader);

  /** Emits when a list that failed to load is worth asking for again. */
  readonly changes$ = this.loader.changes$;

  /** Without an environment the metadata streams are empty, which says nothing about a name being wrong. */
  get hasActiveEnvironment(): boolean {
    return this.loader.hasActiveEnvironment;
  }

  /** `loading` is the spinner of this call, see `MetadataRequest.loading`. */
  getAttributes(entityLogicalName: string, loading?: Subject<boolean>): Observable<AttributeModel[]> {
    return this.loader.load<AttributeResponseModel, AttributeModel[]>({
      kind: CacheKeys.EntityAttributes,
      parts: [entityLogicalName],
      url: envUrl => API_ENDPOINTS.attributes.getResourceUrl(envUrl, entityLogicalName),
      map: toQueryableAttributeModels,
      empty: [],
      loading
    });
  }

  /**
   * Columns that can be used in `from` / `to` of a link-entity. Unlike getAttributes it is not
   * limited by IsValidForForm / IsValidForRead and keeps companion columns.
   */
  getJoinAttributes(entityLogicalName: string, loading?: Subject<boolean>): Observable<AttributeModel[]> {
    return this.loader.load<AttributeResponseModel, AttributeModel[]>({
      kind: CacheKeys.JoinAttributes,
      parts: [entityLogicalName],
      url: envUrl => API_ENDPOINTS.joinAttributes.getResourceUrl(envUrl, entityLogicalName),
      map: toAttributeModels,
      empty: [],
      loading
    });
  }
}

/** A column is usable if it is valid for forms, or readable and not a companion (`AttributeOf` unset). */
export function isQueryableAttribute(a: AttributeDefinitionModel): boolean {
  return a.IsValidForForm === true || (a.IsValidForRead === true && a.AttributeOf == null);
}

function toQueryableAttributeModels(response: AttributeResponseModel): AttributeModel[] {
  return toAttributeModels({ value: response.value.filter(isQueryableAttribute) });
}

function toAttributeModels({ value }: AttributeResponseModel): AttributeModel[] {
  return value.map(({ LogicalName: logicalName, SchemaName: schemaName, DisplayName, AttributeType: attributeType }): AttributeModel =>
    ({ logicalName, displayName: userLabel(DisplayName), attributeType, ...(schemaName && { schemaName }) }));
}
