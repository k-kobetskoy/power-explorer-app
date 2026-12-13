import { Injectable } from '@angular/core';
import { Observable, of, combineLatest, map, switchMap, shareReplay, catchError, takeUntil, BehaviorSubject, startWith, defer } from 'rxjs';
import { QueryNode } from '../models/query-node';
import { NodeAttribute } from '../models/node-attribute';
import { RequiredNodeValidatorService } from './attribute-services/validators/tree/required-node-validator.service';
import { QueryNodeTree } from '../models/query-node-tree';
import { VALID_RESULT, ValidationResult, couldNotCheck, mergeResults } from '../models/validation-result';

export { VALID_RESULT, mergeResults } from '../models/validation-result';
export type { ValidationResult } from '../models/validation-result';

@Injectable({ providedIn: 'root' })
export class ValidationService {
    constructor(private requiredNodeValidator: RequiredNodeValidatorService) { }

    /**
     * A check that fails is not a pass: an error in a validator, or in the stream it builds, gives an invalid
     * result saying the check could not be made. The validators run when the result is subscribed to, not
     * when it is created, so they see the tree as it is by then (a node gets its parent after its attributes exist).
     */
    setupNodeAttributeValidation(nodeAttribute: NodeAttribute): Observable<ValidationResult> {
        if (nodeAttribute.validators.length === 0) {
            return of(VALID_RESULT);
        }

        const validatorResults$ = nodeAttribute.validators.map(validator =>
            defer(() => validator.validate(nodeAttribute)).pipe(
                catchError(error => this.reportCouldNotCheck(`validator ${validator.constructor.name}`, error))
            )
        );

        return combineLatest(validatorResults$).pipe(
            map(mergeResults),
            catchError(error => this.reportCouldNotCheck(`attribute ${nodeAttribute.editorName}`, error)),
            shareReplay({ bufferSize: 1, refCount: true }),
            takeUntil(nodeAttribute.destroyed$),
        );
    }

    setupNodeValidation(node: QueryNode): Observable<ValidationResult> {
        // Attributes validation observable. Always built: a new node has no attributes yet
        const attributeValidationResults$ = node.attributes$.pipe(
            switchMap(attributes => {
                if (!attributes || attributes.length === 0) {
                    return of(VALID_RESULT);
                }

                const validationResults$ = attributes.map(attr => attr ? attr.validationResult$ : of(VALID_RESULT));

                return combineLatest(validationResults$).pipe(map(mergeResults));
            })
        );

        // Return attribute validation results if there are no node validators
        if (node.validators.length === 0) {
            return attributeValidationResults$.pipe(
                catchError(error => this.reportCouldNotCheck(`node ${node.defaultNodeDisplayValue}`, error)),
                shareReplay({ bufferSize: 1, refCount: true }),
                takeUntil(node.destroyed$)
            );
        }

        // Node validation observable
        const nodeValidatorResults$ = node.validators.map(validator =>
            defer(() => validator.validate(node)).pipe(
                catchError(error => this.reportCouldNotCheck(`validator ${validator.constructor.name}`, error))
            )
        );

        // Combine node validators with attribute validation
        return combineLatest([
            combineLatest(nodeValidatorResults$).pipe(map(mergeResults)),
            attributeValidationResults$
        ]).pipe(
            map(mergeResults),
            catchError(error => this.reportCouldNotCheck(`node ${node.defaultNodeDisplayValue}`, error)),
            shareReplay({ bufferSize: 1, refCount: true }), //TODO: Check if this is needed.
            takeUntil(node.destroyed$)
        );
    }

    /**
     * Validation of the whole tree. Follows every emission of nodeTree, including a replacement of the
     * tree by Parse, and never completes, so one subscription lasts for the lifetime of NodeTreeService.
     */
    setupNodeTreeValidation(nodeTree: BehaviorSubject<QueryNodeTree>): Observable<ValidationResult> {
        const treeValidation$ = this.requiredNodeValidator.validate(nodeTree);

        // Re-subscribes to the node validations whenever the tree emits (node added/removed or tree replaced)
        const nodesValidation$ = nodeTree.pipe(
            switchMap(tree => {
                if (!tree || !tree.root) {
                    return of(VALID_RESULT);
                }

                const nodeValidations: Observable<ValidationResult>[] = [];

                for (const node of tree) {
                    if (node && node.validationResult$) {
                        nodeValidations.push(node.validationResult$);
                    }
                }

                if (nodeValidations.length === 0) {
                    return of(VALID_RESULT);
                }

                // combineLatest will emit whenever any of the node validation observables emit
                return combineLatest(nodeValidations).pipe(
                    map(mergeResults),
                    catchError(error => this.reportCouldNotCheck('the node tree', error)),
                    // Until every validator of this tree has answered (metadata may still be loading) the tree
                    // is not valid; without this the verdict of the previous tree would stay in effect
                    startWith({ isValid: false, errors: [] as string[] })
                );
            })
        );

        return combineLatest([treeValidation$, nodesValidation$]).pipe(
            // Overall validation fails if the validation of the tree or of any node fails
            map(mergeResults)
        );
    }

    private reportCouldNotCheck(what: string, error: unknown): Observable<ValidationResult> {
        console.error(`Validation error in ${what}:`, error);
        return of(couldNotCheck(error));
    }
}
