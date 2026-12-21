import { Injectable } from '@angular/core';
import { Observable, combineLatest, distinctUntilChanged, map, takeUntil } from 'rxjs';
import { AttributeNames } from 'src/app/components/query-builder/models/constants/attribute-names';
import { isFetchXmlTrue } from '../../../../models/fetch-xml-boolean';
import { QueryNode } from 'src/app/components/query-builder/models/query-node';
import { VALID_RESULT, ValidationResult } from '../../../validation.service';
import { invalidAt } from '../../../../models/validation-result';
import { INodeValidator } from '../../abstract/i-node-validator';
import { valueOf$ } from './node-values';

const MESSAGE = "Top can't be used together with Page size, Page or Total record count. Clear Top or those fields.";

/**
 * Dataverse rejects a fetch that has `top` together with `count`, `page` or `returntotalrecordcount`
 * (Microsoft Learn, "Page results" and "Count rows"). The error sits on Top, and the user's input is not changed.
 * The value counts, not the attribute: a cleared field stays on the node with an empty value.
 */
@Injectable({ providedIn: 'root' })
export class FetchNodeTopPagingValidatorService implements INodeValidator {

  validate(node: QueryNode): Observable<ValidationResult> {
    return combineLatest([
      valueOf$(node, AttributeNames.rootTop),
      valueOf$(node, AttributeNames.rootRecordsPerPage),
      valueOf$(node, AttributeNames.rootPage),
      valueOf$(node, AttributeNames.rootTotalRecordsCount)
    ]).pipe(
      map(([top, count, page, totalRecordsCount]) =>
        top && (count || page || isFetchXmlTrue(totalRecordsCount)) ? invalidAt(MESSAGE, AttributeNames.rootTop) : VALID_RESULT),
      distinctUntilChanged((a, b) => a.isValid === b.isValid),
      takeUntil(node.destroyed$)
    );
  }
}
