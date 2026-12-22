// PER-236 prototype. Six structural rules; texts and fields are those of the old validators.
import { comparesColumns } from '../models/constants/column-comparison';
import { FilterStaticData } from '../models/constants/ui/filter-static-data';
import { EntitySite, entityNameSiteProblem } from '../models/entity-name-rule';
import { isFetchXmlTrue } from '../models/fetch-xml-boolean';
import { CROSS_APPLY_LINK_TYPE } from '../models/constants/ui/link-type-options';
import { ModelNode, TreeIndex, indexOf, valueOf } from './tree';

export interface Problem {
  nodeId: string;
  field: string;
  message: string;
  kind: 'error' | 'couldNotCheck';
}

interface Context {
  index: TreeIndex;
  collisions: ReadonlyMap<string, string>;
  siteOf: (node: ModelNode) => EntitySite;
  main: EntitySite | null;
  links: readonly EntitySite[];
}

type Report = (field: string, message: string) => void;
type Rule = (node: ModelNode, context: Context, report: Report) => void;

const text = (node: ModelNode | null | undefined, name: string) => (valueOf(node, name) ?? '').trim();

const entityRequiredName: Rule = (node, _, report) => {
  if ((node.tag === 'entity' || node.tag === 'link-entity') && valueOf(node, 'name') === undefined) {
    report('name', `Entity name is required.`);
  }
};

const attributeRequiredName: Rule = (node, _, report) => {
  if (node.tag === 'attribute' && valueOf(node, 'name') === undefined) report('name', `Attribute 'name' is required.`);
};

const conditionRequiredParts: Rule = (node, _, report) => {
  if (node.tag !== 'condition') return;
  const operator = text(node, 'operator');
  if (!text(node, 'attribute')) report('attribute', `Attribute 'attribute' is required.`);

  const values = node.children.filter(child => child.tag === 'value');
  if (FilterStaticData.isMultiValueOperator(operator)) {
    const filled = values.filter(value => text(value, 'valuenodeinnertext')).length;
    if (FilterStaticData.isTwoValueOperator(operator)) {
      if (values.length !== 2 || filled !== 2) report('values', `Operator '${operator}' needs exactly two values.`);
    } else if (filled === 0) {
      report('values', `Operator '${operator}' needs at least one value.`);
    }
  } else if (operator && !FilterStaticData.isValuelessOperator(operator) && values.length > 0) {
    report('value', `Operator '${operator}' takes one value in the 'value' attribute, not <value> elements.`);
  } else if (valueOf(node, 'valueof') !== undefined) {
    if (comparesColumns(operator) && !text(node, 'valueof')) report('valueof', `Operator '${operator}' needs a column to compare with.`);
  } else if (!FilterStaticData.isValuelessOperator(operator) && !text(node, 'value')) {
    report(operator ? 'value' : 'operator', `Operator '${operator}' needs a value.`);
  }
};

const fetchTopPaging: Rule = (node, _, report) => {
  if (node.tag === 'fetch' && valueOf(node, 'top') &&
    (valueOf(node, 'count') || valueOf(node, 'page') || isFetchXmlTrue(valueOf(node, 'returntotalrecordcount')))) {
    report('top', "Top can't be used together with Page size, Page or Total record count. Clear Top or those fields.");
  }
};

const aliasCollision: Rule = (node, context, report) => {
  const message = context.collisions.get(node.id);
  if (message) report(node.tag === 'attribute' && !text(node, 'alias') ? 'name' : 'alias', message);
};

const entityName: Rule = (node, context, report) => {
  if (node.tag !== 'condition' && node.tag !== 'order') return;
  const name = valueOf(node, 'entityname');
  if (!name) return;
  const problem = entityNameSiteProblem({ holder: context.siteOf(node), main: context.main, links: context.links }, name);
  if (problem) report('entityname', problem);
};

/** Registry order: node rules first, then attribute rules. */
const RULES: readonly Rule[] = [entityRequiredName, attributeRequiredName, conditionRequiredParts, fetchTopPaging, aliasCollision, entityName];

export function validate(tree: ModelNode): Problem[] {
  const index = indexOf(tree);
  const context = createContext(tree, index);
  const problems: Problem[] = [];
  for (const node of index.active) {
    for (const rule of RULES) {
      try {
        rule(node, context, (field, message) => problems.push({ nodeId: node.id, field, message, kind: 'error' }));
      } catch (error) {
        problems.push({ nodeId: node.id, field: '', message: String(error), kind: 'couldNotCheck' });
      }
    }
  }
  return problems;
}

function createContext(tree: ModelNode, index: TreeIndex): Context {
  const sites = new Map<ModelNode, EntitySite>();
  const siteOf = (node: ModelNode): EntitySite => {
    let site = sites.get(node);
    if (!site) {
      site = {
        tag: node.tag,
        linkType: text(node, 'link-type'),
        name: valueOf(node, 'name') ?? '',
        alias: valueOf(node, 'alias') ?? '',
        get parent() {
          const parent = index.parentOf.get(node.id);
          return parent ? siteOf(parent) : null;
        }
      };
      sites.set(node, site);
    }
    return site;
  };
  return {
    index,
    siteOf,
    main: index.main && siteOf(index.main),
    links: index.links.map(siteOf),
    collisions: findCollisions(tree, index)
  };
}

/** findAliasCollisions of query-warnings.ts over the plain tree, without the primary key (it needs metadata). */
function findCollisions(root: ModelNode, index: TreeIndex): Map<string, string> {
  const linkAliases = new Map<string, ModelNode[]>();
  const columns = new Map<string, ModelNode[]>();
  const columnNames = new Map<ModelNode, string>();
  const bareKeys = new Map<ModelNode, string | null>();
  const aliasedCrossApply: ModelNode[] = [];
  const aggregate = isFetchXmlTrue(text(root, 'aggregate'));
  const add = (groups: Map<string, ModelNode[]>, key: string, node: ModelNode) => {
    const group = groups.get(key);
    if (group) group.push(node); else groups.set(key, [node]);
  };

  for (const node of index.active) {
    const parent = index.parentOf.get(node.id);
    if (!parent) continue;
    if (node.tag === 'link-entity') {
      const alias = text(node, 'alias');
      if (alias) add(linkAliases, alias.toLowerCase(), node);
    } else if (node.tag === 'attribute') {
      const name = text(node, 'name');
      const alias = text(node, 'alias');
      const crossApply = parent.tag === 'link-entity' && text(parent, 'link-type').toLowerCase() === CROSS_APPLY_LINK_TYPE;
      if (name && alias && crossApply && !(aggregate && text(node, 'aggregate') === 'count')) {
        aliasedCrossApply.push(node);
        continue;
      }
      const column = parent.tag === 'link-entity' && !crossApply ? alias : alias || name;
      if (!name || !column) continue;
      add(columns, column.toLowerCase(), node);
      columnNames.set(node, column);
      bareKeys.set(node, alias ? null : `${parent.id}|${name.toLowerCase()}`);
    }
  }

  const collisions = new Map<string, string>();
  linkAliases.forEach(nodes => {
    if (nodes.length < 2) return;
    nodes.forEach(node => collisions.set(node.id, `The alias '${text(node, 'alias')}' is already used by another entity or link-entity`));
  });
  columns.forEach(nodes => {
    if (nodes.length < 2) return;
    const keys = new Set(nodes.map(node => bareKeys.get(node)));
    if (keys.size === 1 && !keys.has(null)) return;
    nodes.forEach(node => collisions.set(node.id,
      `The column name '${columnNames.get(node)}' is used by another attribute; column names must be unique in the query`));
  });
  aliasedCrossApply.forEach(node => collisions.set(node.id,
    `A link-entity of type '${CROSS_APPLY_LINK_TYPE}' does not accept an alias on its columns: Dataverse rejects the query`));
  return collisions;
}
