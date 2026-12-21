import { TestBed } from '@angular/core/testing';
import { Observable, of, throwError } from 'rxjs';
import { NodeTreeService } from './node-tree.service';
import { ValidationService } from './validation.service';
import { AttributeFactoryService } from './attribute-services/attribute-factory.service';
import { IAttributeValidator } from './attribute-services/abstract/i-attribute-validator';
import { INodeValidator } from './attribute-services/abstract/i-node-validator';
import { QueryNode } from '../models/query-node';
import { QueryNodeData } from '../models/constants/query-node-data';
import { AttributeData } from '../models/constants/attribute-data';
import { NodeAttribute } from '../models/node-attribute';
import { ValidationResult, VALID_RESULT, couldNotCheck, mergeResults } from '../models/validation-result';
import { provideQueryBuilderTesting } from './query-builder-test-providers';

describe('Validation rules', () => {
  let validation: ValidationService;
  let root: QueryNode;
  let attribute: NodeAttribute;

  function lastResult(result$: Observable<ValidationResult>): ValidationResult {
    let last!: ValidationResult;
    result$.subscribe(result => last = result).unsubscribe();
    return last;
  }

  const valid: IAttributeValidator = { validate: () => of(VALID_RESULT) };
  const invalid: IAttributeValidator = { validate: () => of({ isValid: false, errors: ['bad'] }) };

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: provideQueryBuilderTesting() });
    validation = TestBed.inject(ValidationService);
    root = TestBed.inject(NodeTreeService).getNodeTree().value.root;
    attribute = TestBed.inject(AttributeFactoryService).createAttribute('top', root, '5');
    vi.spyOn(console, 'error').mockReturnValue(undefined);
  });

  it('merges results: valid when all are, with all the errors in order', () => {
    expect(mergeResults([])).toEqual(VALID_RESULT);
    expect(mergeResults([VALID_RESULT, { isValid: false, errors: ['a'] }, { isValid: false, errors: ['b', 'c'] }]))
      .toEqual({ isValid: false, errors: ['a', 'b', 'c'] });
  });

  it('keeps the mark of a check that could not be made when results are merged', () => {
    expect(mergeResults([VALID_RESULT, couldNotCheck('offline')]).couldNotCheck).toBe(true);
    expect(mergeResults([VALID_RESULT, { isValid: false, errors: ['a'] }]).couldNotCheck).toBeUndefined();
  });

  it('makes a validator that throws an invalid result, not a valid one', () => {
    attribute.validators = [valid, { validate: () => throwError(() => new Error('boom')) }];

    expect(lastResult(validation.setupNodeAttributeValidation(attribute))).toEqual(couldNotCheck(new Error('boom')));
    expect(couldNotCheck(new Error('boom'))).toEqual({ isValid: false, errors: ['Could not check: boom'], couldNotCheck: true });
  });

  it('makes a validator that throws before it returns a stream an invalid result too', () => {
    attribute.validators = [{ validate: () => { throw new Error('early'); } }];

    expect(lastResult(validation.setupNodeAttributeValidation(attribute)).errors).toEqual(['Could not check: early']);
  });

  it('keeps the answers of the other validators next to the one that could not check', () => {
    attribute.validators = [invalid, { validate: () => throwError(() => 'offline') }];

    expect(lastResult(validation.setupNodeAttributeValidation(attribute))).toEqual({ isValid: false, errors: ['bad', 'Could not check: offline'], couldNotCheck: true });
  });

  it('makes a node validator that throws an invalid node', () => {
    const throwing: INodeValidator = { validate: () => throwError(() => new Error('node boom')) };
    root.validators = [throwing];

    const result = lastResult(validation.setupNodeValidation(root));

    expect(result.isValid).toBe(false);
    expect(result.errors).toContain('Could not check: node boom');
  });

  it('runs the validators when the result is subscribed to, not when it is created', () => {
    const validate = vi.fn().mockName('validate').mockReturnValue(of(VALID_RESULT));
    attribute.validators = [{ validate }];

    const result$ = validation.setupNodeAttributeValidation(attribute);
    expect(validate).not.toHaveBeenCalled();

    lastResult(result$);
    expect(validate).toHaveBeenCalledTimes(1);
  });

  it('checks a link-type the same way whether a form or Parse created it', () => {
    const link = TestBed.inject(NodeTreeService).addNode(QueryNodeData.Link.NodeName, root.next);
    link.setAttribute(AttributeData.Link.Type, 'nope');
    const parsed = TestBed.inject(AttributeFactoryService).createAttribute('link-type', link, 'nope');

    expect(lastResult(link.findAttribute('link-type')!.validationResult$).errors).toEqual(['Invalid link type.']);
    expect(lastResult(parsed.validationResult$).errors).toEqual(['Invalid link type.']);
  });
});
