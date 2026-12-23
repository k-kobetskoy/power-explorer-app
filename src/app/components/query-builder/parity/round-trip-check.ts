import { expect } from 'vitest';
import { ModelNode } from '../core/model-node';
import { parse } from '../core/parse';
import { render } from '../core/render';
import { findAttributeType } from '../models/node-types';
import { newNodeId } from '../store/node-id';

/** Without what XML does not carry: ids, empty attributes, and flags that say `false` where that is the default. */
function contentOf({ tag, attributes, children, comments, disabled }: ModelNode): object {
  const written = attributes.filter(({ name, value }) =>
    value !== '' && !(findAttributeType(tag, name)?.ignoreFalse && (value === 'false' || value === '0')));

  return { tag, attributes: written, children: children.map(contentOf), comments, disabled };
}

/** The tree comes back from its own XML: the same nodes, attributes, values, comments and turned-off marks. */
export function expectSameAfterRoundTrip(tree: ModelNode): void {
  const parsed = parse(render(tree).text, { newId: newNodeId });

  expect('errors' in parsed ? parsed.errors : contentOf(parsed.tree)).toEqual(contentOf(tree));
}
