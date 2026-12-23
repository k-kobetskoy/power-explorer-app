import { AttributeNames } from '../models/constants/attribute-names';
import { Metadata, findByName } from './metadata';
import { ModelNode, attributeValue } from './model-node';
import { indexOf } from './tree-index';

/**
 * The name the Web API has for the rows of the main entity. Null while the name is missing or is not an entity of
 * the environment, also while the list of entities is not loaded.
 */
export function entitySetNameOf(tree: ModelNode, metadata: Metadata): string | null {
  const main = indexOf(tree).main;
  const name = main && attributeValue(main, AttributeNames.entityName);
  const entities = metadata.entities();
  return name && entities.state === 'loaded' ? findByName(entities.data, name)?.entitySetName ?? null : null;
}
