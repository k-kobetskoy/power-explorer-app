/** Where a link-entity sits in the tree, and what follows from that place. */
import { AttributeNames } from '../models/constants/attribute-names';
import { isFetchXmlTrue } from '../models/fetch-xml-boolean';
import { LinkPlace, isFilterLinkType, isFilteringSite } from '../models/filtering-link';
import { entityNamesOf } from './entity-names';
import { ModelNode, attributeValue } from './model-node';
import { TreeIndex } from './tree-index';

const valueOf = (node: ModelNode, name: string) => (attributeValue(node, name) ?? '').trim();

export function linkPlaceOf(index: TreeIndex, linkId: string): LinkPlace | null {
  const tag = index.parentOf.get(linkId)?.tag;
  return tag === 'entity' || tag === 'link-entity' || tag === 'filter' ? tag : null;
}

export function isFilteringLink(index: TreeIndex, linkId: string): boolean {
  const link = index.byId.get(linkId);
  return !!link && isFilteringSite(entityNamesOf(index).siteOf(link));
}

/** The type that sits on the intersect link of an N:N pair, seen from the link under it. Null for any other link. */
export function pairTypeOf(index: TreeIndex, linkId: string): { type: string; entity: string } | null {
  const intersect = index.parentOf.get(linkId);
  if (!intersect || intersect.tag !== 'link-entity' || !isFetchXmlTrue(valueOf(intersect, AttributeNames.linkIntersect))) {
    return null;
  }

  const type = valueOf(intersect, AttributeNames.linkType);
  return isFilterLinkType(type) ? { type, entity: valueOf(intersect, AttributeNames.linkEntity) } : null;
}
