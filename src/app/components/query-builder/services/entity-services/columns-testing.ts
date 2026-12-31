import { map } from 'rxjs';
import { AttributeEntityService } from './attribute-entity.service';

/**
 * A fake `getColumns` for specs that fake `getAttributes`: both lists are the faked one.
 * Use it only while `getAttributes` is faked: the real one reads `getColumns`.
 */
export const columnsFromAttributes = (service: AttributeEntityService): AttributeEntityService['getColumns'] =>
  (entityName, loading) => service.getAttributes(entityName, loading).pipe(map(columns => ({ offered: columns, readable: columns })));
