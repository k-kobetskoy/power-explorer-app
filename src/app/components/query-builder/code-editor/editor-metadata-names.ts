import { Observable, Subscription, catchError, map, of, switchMap, take } from 'rxjs';
import { AttributeModel } from 'src/app/models/incoming/attrubute/attribute-model';
import { EntityModel } from 'src/app/models/incoming/environment/entity-model';
import { AttributeEntityService } from '../services/entity-services/attribute-entity.service';
import { EntityEntityService } from '../services/entity-services/entity-entity.service';
import { MetadataNames, NameFilter, NameSuggestion } from './attribute-value-completion';

type EntityLookup = Pick<EntityEntityService, 'getEntities' | 'changes$' | 'hasActiveEnvironment'>;
type AttributeLookup = Pick<AttributeEntityService, 'getAttributes' | 'getJoinAttributes'>;

/**
 * The names the editor offers, read from the same metadata services as the forms. Every call reads the services
 * again instead of keeping a stream: a kept stream would repeat the names of the previous environment after a switch.
 * A load that failed is not asked for again until `changes$` says that something worth a new try happened,
 * so typing in the editor does not send a request on every letter.
 */
export class EditorMetadataNames implements MetadataNames {
  private readonly failed = new Set<string>();
  private readonly retrySubscription: Subscription;

  constructor(
    private readonly entityService: EntityLookup, private readonly attributeService: AttributeLookup, readonly filter?: NameFilter
  ) {
    this.retrySubscription = entityService.changes$.subscribe(() => this.failed.clear());
  }

  dispose(): void {
    this.retrySubscription.unsubscribe();
  }

  entities(): Observable<NameSuggestion[] | null> {
    return this.load('entities', () => this.entityService.getEntities());
  }

  columns(entityName: string, forJoin: boolean): Observable<NameSuggestion[] | null> {
    return this.entities().pipe(
      switchMap(entities => {
        // A name that is not in the list is a name still being typed: Dataverse would only answer with an error
        const wanted = entityName.trim().toLowerCase();
        const entity = entities?.find(candidate => candidate.logicalName.toLowerCase() === wanted);
        if (!entity) return of(null);

        const kind = forJoin ? 'join-columns' : 'columns';
        return this.load(`${kind}|${entity.logicalName}`, () => forJoin
          ? this.attributeService.getJoinAttributes(entity.logicalName)
          : this.attributeService.getAttributes(entity.logicalName));
      })
    );
  }

  private load(key: string, request: () => Observable<(EntityModel | AttributeModel)[]>): Observable<NameSuggestion[] | null> {
    if (!this.entityService.hasActiveEnvironment || this.failed.has(key)) return of(null);

    return request().pipe(
      take(1),
      map(items => items
        .map(({ logicalName, displayName }): NameSuggestion => ({ logicalName, displayName }))
        .sort((first, second) => first.logicalName.localeCompare(second.logicalName))),
      catchError(error => {
        this.failed.add(key);
        console.error(`Error loading metadata ${key} for editor completion:`, error);
        return of(null);
      })
    );
  }
}
