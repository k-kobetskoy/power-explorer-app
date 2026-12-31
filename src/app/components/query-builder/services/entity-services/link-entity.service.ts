import { Injectable, inject } from '@angular/core';
import { Observable, Subject } from 'rxjs';
import { API_ENDPOINTS } from 'src/app/config/api-endpoints';
import { CacheKeys } from 'src/app/config/cache-keys';
import { MetadataLoader } from './abstract/metadata-loader';
import {
  LinkEntityRawResponse, LinkEntityResponseModel, ManyToManyModel, ManyToManyResponse, RelationshipModel, RelationshipResponse, RelationshipType
} from 'src/app/models/incoming/link/link-entity-response-model';

@Injectable()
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
        LogicalName: response.LogicalName || '',
        OneToManyRelationships: toRelationshipModels(response.OneToManyRelationships, RelationshipType.OneToMany),
        ManyToOneRelationships: toRelationshipModels(response.ManyToOneRelationships, RelationshipType.ManyToOne),
        ManyToManyRelationships: toManyToManyModels(response.ManyToManyRelationships)
      }),
      empty: { OneToManyRelationships: [], ManyToOneRelationships: [], ManyToManyRelationships: [] },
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

function toManyToManyModels(relationships: ManyToManyResponse[] | undefined): ManyToManyModel[] {
  return (relationships ?? []).map(rel => ({
    SchemaName: rel.SchemaName || '',
    IntersectEntityName: rel.IntersectEntityName || '',
    Entity1LogicalName: rel.Entity1LogicalName || '',
    Entity1IntersectAttribute: rel.Entity1IntersectAttribute || '',
    Entity1NavigationPropertyName: rel.Entity1NavigationPropertyName || '',
    Entity2LogicalName: rel.Entity2LogicalName || '',
    Entity2IntersectAttribute: rel.Entity2IntersectAttribute || '',
    Entity2NavigationPropertyName: rel.Entity2NavigationPropertyName || ''
  }));
}
