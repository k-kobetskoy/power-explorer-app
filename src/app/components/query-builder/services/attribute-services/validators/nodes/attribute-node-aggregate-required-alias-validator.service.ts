import { isFetchXmlTrue } from 'src/app/components/query-builder/models/fetch-xml-boolean';
import { Injectable } from '@angular/core';
import { Observable, distinctUntilChanged, switchMap, map, of } from 'rxjs';
import { AttributeNames } from 'src/app/components/query-builder/models/constants/attribute-names';
import { QueryNode } from 'src/app/components/query-builder/models/query-node';
import { ValidationResult, VALID_RESULT } from '../../../validation.service';
import { invalidAt } from '../../../../models/validation-result';
import { INodeValidator } from '../../abstract/i-node-validator';

/**
 *  Validates that the Attribute node has an alias attribute when using aggregation in the fetch node.
 */

@Injectable({  providedIn: 'root' })
export class AttributeNodeAggregateRequiredAliasValidatorService implements INodeValidator {

  constructor() { }

  validate(node: QueryNode): Observable<ValidationResult> {
    const rootNode = node.getRootNode();

    return rootNode.attributes$.pipe(
      map(attributes => attributes.find(attr => attr.editorName === AttributeNames.attributeAggregate)),
      distinctUntilChanged(),
      switchMap(aggregateAttr => {
        if (!aggregateAttr) {
          return of(VALID_RESULT); 
        }

        // Watch for changes to the aggregate value
        return aggregateAttr.value$.pipe(
          distinctUntilChanged(),
          switchMap(isAggregate => {

            if (!isFetchXmlTrue(isAggregate)) {
              return of(VALID_RESULT);
            }
            
            // If aggregate is true, check for alias attribute
            return node.attributes$.pipe(
              map(nodeAttributes => nodeAttributes.find(attr => attr.editorName === AttributeNames.attributeAlias)),
              distinctUntilChanged(),
              switchMap(aliasAttr => {
                if (!aliasAttr) {
                  return of(invalidAt('Alias attribute is required when using aggregation.', AttributeNames.attributeAlias, { afterLeave: true }));
                }
                
                // Check if alias has a value
                return aliasAttr.value$.pipe(
                  distinctUntilChanged(),
                  map(alias => {
                    if (alias.trim() === '') {
                      return invalidAt('Alias is required when using aggregation.', AttributeNames.attributeAlias, { afterLeave: true });
                    }
                    return VALID_RESULT;
                  })
                );
              })
            );
          })
        );
      })
    );
  }
}
