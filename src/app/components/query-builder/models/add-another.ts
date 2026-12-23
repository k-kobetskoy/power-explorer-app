import { NodeTag } from './node-types';

const COLUMN_TAGS: readonly NodeTag[] = ['attribute', 'all-attributes', 'order'];

/**
 * Whether "Add another" applies to a node: not to the fetch or the entity, to a value only under a multi-value
 * condition, and not to a column or an order of a link that only filters (it would be one more error).
 */
export function offersAnother(tag: NodeTag, parent: { takesValues: boolean; onlyFilters: boolean } | null): boolean {
  if (tag === 'value' && parent) return parent.takesValues;
  if (COLUMN_TAGS.includes(tag) && parent?.onlyFilters) return false;
  return tag !== 'fetch' && tag !== 'entity';
}
