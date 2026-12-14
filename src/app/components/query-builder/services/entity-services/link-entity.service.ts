import { Injectable, inject } from '@angular/core';
import { Observable, Subject } from 'rxjs';
import { API_ENDPOINTS } from 'src/app/config/api-endpoints';
import { CacheKeys } from 'src/app/config/cache-keys';
import { MetadataLoader } from './abstract/metadata-loader';
import {
  LinkEntityRawResponse, LinkEntityResponseModel, RelationshipModel, RelationshipResponse, RelationshipType
} from 'src/app/models/incoming/link/link-entity-response-model';

@Injectable({ providedIn: 'root' })
export class LinkEntityService {
  private readonly loader = inject(MetadataLoader);

  /** Emits when a list that failed to load is worth asking for again. */
  readonly changes$ = this.loader.changes$;

  getLinkEntities(entityLogicalName: string, loading?: Subject<boolean>): Observable<LinkEntityResponseModel> {
    return this.loader.load<LinkEntityRawResponse, LinkEntityResponseModel>({
      kind: CacheKeys.LinkEntities,
      parts: [entityLogicalName],
      url: envUrl => API_ENDPOINTS.link.getResourceUrl(envUrl, entityLogicalName),
      map: response => ({
        OneToManyRelationships: toRelationshipModels(response.OneToManyRelationships, RelationshipType.OneToMany),
        ManyToOneRelationships: toRelationshipModels(response.ManyToOneRelationships, RelationshipType.ManyToOne)
      }),
      empty: { OneToManyRelationships: [], ManyToOneRelationships: [] },
      loading
    });
  }
}

function toRelationshipModels(relationships: RelationshipResponse[] | undefined, relationshipType: RelationshipType): RelationshipModel[] {
  return (relationships ?? []).map(rel => ({
    ReferencedEntityName: rel.ReferencedEntity || '',
    ReferencedEntityNavigationPropertyName: rel.ReferencedEntityNavigationPropertyName || '',
    ReferencedAttribute: rel.ReferencedAttribute || '',

    SchemaName: rel.SchemaName || '',

    ReferencingEntityName: rel.ReferencingEntity || '',
    ReferencingEntityNavigationPropertyName: rel.ReferencingEntityNavigationPropertyName || '',
    ReferencingAttribute: rel.ReferencingAttribute || '',

    RelationshipType: relationshipType
  }));
}
