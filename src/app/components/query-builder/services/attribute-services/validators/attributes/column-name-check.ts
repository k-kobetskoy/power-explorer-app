import { Observable, map } from 'rxjs';
import { AttributeModel } from 'src/app/models/incoming/attrubute/attribute-model';
import { AttributeEntityService } from '../../../entity-services/attribute-entity.service';
import { retryAfterChange } from '../../../entity-services/abstract/retry-after-change';
import { VALID_RESULT, ValidationResult } from '../../../validation.service';

/**
 * Checks a column name against the columns of one entity. The name is compared exactly, as Dataverse does.
 * Valid while there is no environment, and checked again after a load that failed (see retryAfterChange).
 */
export function columnNameCheck$(
  attributeService: AttributeEntityService,
  lookup: (entityLogicalName: string) => Observable<AttributeModel[]>,
  columnName: string,
  entityLogicalName: string
): Observable<ValidationResult> {
  return retryAfterChange(() => lookup(entityLogicalName).pipe(
    map((attributes: AttributeModel[]) => {
      if (!attributeService.hasActiveEnvironment) {
        return VALID_RESULT;
      }
      if (!attributes || attributes.length === 0) {
        return {
          isValid: false,
          errors: [`Please verify the entity name.`]
        };
      }

      return attributes.some(attr => attr.logicalName === columnName)
        ? VALID_RESULT
        : {
          isValid: false,
          errors: [`'${columnName}' is not a valid attribute.`]
        };
    })
  ), attributeService.changes$);
}
