import { Observable, map } from 'rxjs';
import { AttributeModel } from 'src/app/models/incoming/attrubute/attribute-model';
import { AttributeEntityService, JoinColumns } from '../../../entity-services/attribute-entity.service';
import { retryAfterChange } from '../../../entity-services/abstract/retry-after-change';
import { VALID_RESULT, ValidationResult } from '../../../validation.service';

/** The entity answered with no columns at all: the list did not load, which says nothing about the name. */
export const NO_COLUMNS_LOADED = 'No columns loaded';

/** Whether the entity has a column of this name. Compared exactly, as Dataverse does. */
export function hasColumn(attributes: AttributeModel[], columnName: string): boolean {
  return attributes.some(attr => attr.logicalName === columnName);
}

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
          errors: [NO_COLUMNS_LOADED]
        };
      }

      return hasColumn(attributes, columnName)
        ? VALID_RESULT
        : {
          isValid: false,
          errors: [`'${columnName}' is not a valid attribute.`]
        };
    })
  ), attributeService.changes$);
}

/**
 * Checks the `from` or `to` of a link-entity against the join columns of one entity. The same texts for both.
 * A column the entity has but a join does not support gets its own text: the name is right, the type is the problem.
 */
export function joinColumnCheck(columns: JoinColumns, columnName: string, entityLogicalName: string): ValidationResult {
  if (columns.usable.length === 0 && columns.unsupported.length === 0) {
    return { isValid: false, errors: [NO_COLUMNS_LOADED] };
  }
  if (hasColumn(columns.usable, columnName)) {
    return VALID_RESULT;
  }

  return {
    isValid: false,
    errors: [hasColumn(columns.unsupported, columnName)
      ? `'${columnName}' is a column of ${entityLogicalName}, but this app does not support joins on its type.`
      : `'${columnName}' is not a column of ${entityLogicalName}.`]
  };
}
