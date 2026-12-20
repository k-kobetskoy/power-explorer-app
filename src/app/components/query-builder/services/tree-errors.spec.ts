import { QueryNode } from '../models/query-node';
import { invalidAt, VALID_RESULT } from '../models/validation-result';
import { COLUMN_ENTITY_NOT_VALID, LINK_ENTITY_NAME_NOT_VALID, PARENT_ENTITY_NOT_VALID } from './attribute-services/validators/consequence-errors';
import { TreeValidationState, stateErrors, stateResult } from './validation.service';

describe('Errors of the tree', () => {
  const node = (name: string) => ({ nodeName: name } as QueryNode);
  const entity = node('Entity');
  const attribute = node('Attribute');
  const link = node('Link Entity');

  it('are listed per node, in the order of the tree, with the error of the tree itself first', () => {
    const state: TreeValidationState = {
      tree: { isValid: false, errors: ['Entity node is required'] },
      nodes: [{ node: entity, result: invalidAt('Entity name is required.', 'name') }, { node: attribute, result: VALID_RESULT }, { node: link, result: invalidAt('x', 'alias') }],
      pending: false
    };

    expect(stateErrors(state).map(group => [group.node, group.errors.map(error => error.message)])).toEqual([
      [null, ['Entity node is required']], [entity, ['Entity name is required.']], [link, ['x']]
    ]);
    expect(stateResult(state).errors).toEqual(['Entity node is required', 'Entity name is required.', 'x']);
  });

  it('leave out an error that only follows from another one, and the node that has no other', () => {
    const state: TreeValidationState = {
      tree: VALID_RESULT,
      nodes: [
        { node: entity, result: invalidAt(`Entity 'acount' not found.`, 'name') },
        { node: attribute, result: invalidAt(PARENT_ENTITY_NOT_VALID, 'name') },
        { node: link, result: { isValid: false, errors: [LINK_ENTITY_NAME_NOT_VALID, COLUMN_ENTITY_NOT_VALID, 'real'] } }
      ],
      pending: false
    };

    expect(stateErrors(state).map(group => [group.node, group.errors.map(error => error.message)])).toEqual([
      [entity, [`Entity 'acount' not found.`]], [link, ['real']]
    ]);
    // The verdict itself still holds them all
    expect(stateResult(state).errors.length).toBe(5);
  });

  it('are not valid while a validator has not answered, with nothing to list', () => {
    const state: TreeValidationState = { tree: VALID_RESULT, nodes: [], pending: true };

    expect(stateResult(state).isValid).toBeFalse();
    expect(stateErrors(state)).toEqual([]);
  });
});
