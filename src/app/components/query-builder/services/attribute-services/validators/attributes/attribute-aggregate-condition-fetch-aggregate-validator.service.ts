import { Injectable } from '@angular/core';
import { Observable, distinctUntilChanged, switchMap, of, combineLatest, map, catchError } from 'rxjs';
import { AttributeNames } from 'src/app/components/query-builder/models/constants/attribute-names';
import { NodeAttribute } from 'src/app/components/query-builder/models/node-attribute';
import { isFetchXmlTrue } from 'src/app/components/query-builder/models/fetch-xml-boolean';
import { ValidationResult, VALID_RESULT } from '../../../validation.service';

@Injectable({
  providedIn: 'root'
})
export class AttributeAggregateConditionFetchAggregateValidatorService {

constructor() { }

validate(attribute: NodeAttribute): Observable<ValidationResult> {
const rootNode = attribute.parentNode.getRootNode();

    return rootNode.attributes$.pipe(
      map(attributes => attributes.find(attr => attr.editorName === AttributeNames.rootAggregate)),
      distinctUntilChanged(),
      switchMap(fetchAggregateAttr => {
        // No aggregate attribute on the fetch node is the same as aggregate="false"
        return combineLatest([
          (fetchAggregateAttr ? fetchAggregateAttr.value$ : of('')).pipe(distinctUntilChanged()),
          attribute.value$.pipe(distinctUntilChanged())
        ]).pipe(
          map(([isAggregate, functionName]) => {
            if (!isFetchXmlTrue(isAggregate)) {
              // An aggregate function (false and empty mean none) needs Aggregate on the Fetch node
              const hasFunction = !!functionName && functionName.trim() !== '' && functionName.trim() !== 'false';
              return hasFunction
                ? { isValid: false, errors: ['Turn on Aggregate on the Fetch node to use an aggregate function'] }
                : VALID_RESULT;
            }

            // Check if function name is provided
            if (!functionName || functionName.trim() === '') {
              return {
                isValid: false,
                errors: ['Aggregate function name is required']
              };
            }

            return VALID_RESULT;
          })
        );
      }),
      catchError(error => {
        console.error('Error in aggregate function name validation:', error);
        return of({
          isValid: false,
          errors: ['Error validating aggregate function name']
        });
      })
    );
  }
}
