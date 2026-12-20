import { isFetchXmlTrue } from 'src/app/components/query-builder/models/fetch-xml-boolean';
import { ColumnPlan, PlannedAttribute, PlannedEntity } from './column-plan';

/**
 * The column plan of FetchXML text, read the way buildColumnPlan reads the query tree. Elements the query
 * builder does not know are skipped. Text that is not well-formed gets a plan that shows whatever Dataverse
 * returns for the primary entity, or none when that entity has no name.
 */
export function buildColumnPlanFromText(xml: string, primaryEntityName: string | null): ColumnPlan {
  const root = new DOMParser().parseFromString(xml, 'text/xml').documentElement;
  const isWellFormed = root?.tagName === 'fetch' && !root.getElementsByTagName('parsererror').length;
  const entity = isWellFormed ? childElements(root, 'entity')[0] : null;

  if (!entity) {
    return primaryEntityName
      ? { aggregate: false, entities: [{ entityName: primaryEntityName, alias: null, linkType: null, attributes: [], allAttributes: true }] }
      : { aggregate: false, entities: [] };
  }

  const aggregate = isFetchXmlTrue(root.getAttribute('aggregate'));
  const entities = [entity, ...Array.from(entity.getElementsByTagName('link-entity'))]
    .filter(element => !!element.getAttribute('name'))
    .map(element => plannedEntity(element, aggregate));

  return { aggregate, entities: entity.getAttribute('name') ? entities : [] };
}

function plannedEntity(element: Element, aggregate: boolean): PlannedEntity {
  const attributes = childElements(element, 'attribute')
    .map((attribute): PlannedAttribute => ({
      name: attribute.getAttribute('name') || null,
      alias: attribute.getAttribute('alias') || null,
      aggregate: attribute.getAttribute('aggregate') || null,
      groupBy: isFetchXmlTrue(attribute.getAttribute('groupby'))
    }))
    .filter(attribute => attribute.name || attribute.alias);

  return {
    entityName: element.getAttribute('name'),
    alias: element.getAttribute('alias') || null,
    linkType: element.getAttribute('link-type')?.trim().toLowerCase() || null,
    attributes,
    allAttributes: !aggregate && (attributes.length === 0 || childElements(element, 'all-attributes').length > 0)
  };
}

function childElements(parent: Element, tagName: string): Element[] {
  return Array.from(parent.children).filter(child => child.tagName === tagName);
}
