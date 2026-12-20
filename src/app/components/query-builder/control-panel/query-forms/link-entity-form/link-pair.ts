import { AttributeNames } from '../../../models/constants/attribute-names';
import { QueryNode } from '../../../models/query-node';
import { JoinColumns, RelationOption, targetJoin } from './link-join';

const same = (a: string, b: string) => (a ?? '').toLowerCase() === (b ?? '').toLowerCase();

const valueOf = (node: QueryNode, attributeName: string) => node.findAttribute(attributeName)?.value$.value ?? '';

/** The link-entity nodes right under a node. */
export function childLinks(node: QueryNode): QueryNode[] {
  const links: QueryNode[] = [];
  for (let current = node.next; current && current.level > node.level; current = current.next) {
    if (current.parent === node && current.tagName === 'link-entity') {
      links.push(current);
    }
  }
  return links;
}

/** The name, from and to a link-entity node holds now. */
export function linkJoinOf(node: QueryNode): JoinColumns {
  return {
    entity: valueOf(node, AttributeNames.linkEntity),
    from: valueOf(node, AttributeNames.linkFromAttribute),
    to: valueOf(node, AttributeNames.linkToAttribute)
  };
}

/** The link to the target of an N:N option under its intersect link; null when there is none. */
export function findTargetLink(intersect: QueryNode, option: RelationOption): QueryNode | null {
  const target = targetJoin(option);
  return childLinks(intersect).find(link => {
    const join = linkJoinOf(link);
    return same(join.entity, target.entity) && same(join.from, target.from) && same(join.to, target.to);
  }) ?? null;
}

/** Attributes the form fills by itself; a link with nothing else and no nodes under it holds nothing the user typed. */
const FILLED_BY_THE_FORM: string[] = [AttributeNames.linkEntity, AttributeNames.linkFromAttribute, AttributeNames.linkToAttribute, AttributeNames.linkType];

/** A link that can go without losing anything: no nodes under it and no attribute but the ones the form fills. */
export function isEmptyLink(node: QueryNode): boolean {
  const hasChildren = !!node.next && node.next.level > node.level;
  const hasOwnContent = node.attributes$.value.some(attribute =>
    !FILLED_BY_THE_FORM.includes(attribute.editorName) && !!attribute.value$.value);
  return !hasChildren && !hasOwnContent;
}
