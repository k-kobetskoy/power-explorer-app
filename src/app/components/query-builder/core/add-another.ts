import { offersAnother } from '../models/add-another';
import { AttributeNames } from '../models/constants/attribute-names';
import { FilterStaticData } from '../models/constants/ui/filter-static-data';
import { isFilteringSite } from '../models/filtering-link';
import { entityNamesOf } from './entity-names';
import { attributeValue } from './model-node';
import { TreeIndex } from './tree-index';

/** `offersAnother` for the nodes of one tree. */
export function canAddAnotherOf(index: TreeIndex): (id: string) => boolean {
  const names = entityNamesOf(index);

  return id => {
    const node = index.byId.get(id);
    const parent = index.parentOf.get(id);

    return !!node && offersAnother(node.tag, parent ? {
      takesValues: FilterStaticData.isMultiValueOperator(attributeValue(parent, AttributeNames.conditionOperator) ?? ''),
      onlyFilters: isFilteringSite(names.siteOf(parent))
    } : null);
  };
}
