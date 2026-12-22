import { Injectable } from '@angular/core';
import { Observable, of, combineLatest, map, switchMap, shareReplay, catchError, takeUntil, BehaviorSubject, startWith, defer } from 'rxjs';
import { QueryNode } from '../models/query-node';
import { activeNodes } from '../models/active-nodes';
import { NodeAttribute } from '../models/node-attribute';
import { RequiredNodeValidatorService } from './attribute-services/validators/tree/required-node-validator.service';
import { QueryNodeTree } from '../models/query-node-tree';
import { VALID_RESULT, ValidationResult, couldNotCheck, mergeResults, tiedTo } from '../models/validation-result';
import { NodeErrors, errorsOf } from '../models/node-errors';
import { isConsequenceError } from './attribute-services/validators/consequence-errors';

export { VALID_RESULT, mergeResults } from '../models/validation-result';
export type { ValidationResult } from '../models/validation-result';

/** The verdicts of the tree validator and of every node, as they stand. */
export interface TreeValidationState {
    tree: ValidationResult;
    nodes: { node: QueryNode; result: ValidationResult }[];
    /** Some validator has not answered yet (metadata may still be loading): the query is not valid, whatever the answers so far. */
    pending: boolean;
}

/** All verdicts of the state in one result. */
export function stateResult(state: TreeValidationState): ValidationResult {
    const merged = mergeResults([state.tree, ...state.nodes.map(entry => entry.result)]);
    return state.pending ? { ...merged, isValid: false } : merged;
}

/**
 * The errors that keep the query from running, per node, in tree order. An error that only follows from another
 * one (see isConsequenceError) is left out: that error is listed on its own node.
 */
export function stateErrors(state: TreeValidationState): NodeErrors[] {
    const groups: NodeErrors[] = [{ node: null, errors: errorsOf(state.tree) }, ...state.nodes.map(({ node, result }) => ({ node, errors: errorsOf(result) }))];

    return groups
        .map(group => ({ ...group, errors: group.errors.filter(error => !isConsequenceError(error.message)) }))
        .filter(group => group.errors.length > 0);
}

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

                // An error of an attribute belongs to the input of that attribute
                const validationResults$ = attributes.map(attr => attr ? attr.validationResult$.pipe(map(result => tiedTo(result, attr.editorName))) : of(VALID_RESULT));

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
        return this.setupNodeTreeState(nodeTree).pipe(map(stateResult));
    }

    /** The same validation, with the verdicts kept apart (see TreeValidationState). */
    setupNodeTreeState(nodeTree: BehaviorSubject<QueryNodeTree>): Observable<TreeValidationState> {
        const treeValidation$ = this.requiredNodeValidator.validate(nodeTree);

        // Re-subscribes to the node validations whenever the tree emits (node added/removed or tree replaced)
        const nodesValidation$ = nodeTree.pipe(
            switchMap((tree): Observable<Pick<TreeValidationState, 'nodes' | 'pending'>> => {
                if (!tree || !tree.root) {
                    return of({ nodes: [], pending: false });
                }

                const nodes: QueryNode[] = [];

                // A node that is turned off has no say: its errors do not keep the query from running
                for (const node of activeNodes(tree.root)) {
                    if (node.validationResult$) {
                        nodes.push(node);
                    }
                }

                if (nodes.length === 0) {
                    return of({ nodes: [], pending: false });
                }

                // combineLatest will emit whenever any of the node validation observables emit
                return combineLatest(nodes.map(node => node.validationResult$)).pipe(
                    map(results => ({ nodes: nodes.map((node, index) => ({ node, result: results[index] })), pending: false })),
                    catchError(error => this.reportCouldNotCheck('the node tree', error).pipe(
                        map(result => ({ nodes: [{ node: tree.root, result }], pending: false })))),
                    // Until every validator of this tree has answered (metadata may still be loading) the tree
                    // is not valid; without this the verdict of the previous tree would stay in effect
                    startWith({ nodes: [], pending: true })
                );
            })
        );

        return combineLatest([treeValidation$, nodesValidation$]).pipe(
            map(([tree, nodes]) => ({ tree, ...nodes }))
        );
    }

    private reportCouldNotCheck(what: string, error: unknown): Observable<ValidationResult> {
        console.error(`Validation error in ${what}:`, error);
        return of(couldNotCheck(error));
    }
}
