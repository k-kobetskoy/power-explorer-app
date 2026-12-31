// Names for the columns of a result that come from the query, not from the answer: the key of a column in
// the rows of an unaliased link changes once a row has a value for it, and these names must not

import { ColumnPlan, PlannedAttribute, PlannedEntity } from './column-plan';

export function attributeIdentity({ name, alias, aggregate, groupBy }: PlannedAttribute): string {
  return JSON.stringify([name, alias, aggregate, groupBy]);
}

/** The attributes as a set: their order in the query does not matter */
function attributeSet(entity: PlannedEntity): string {
  return JSON.stringify([...new Set(entity.attributes.map(attributeIdentity))].sort());
}

/**
 * A name for each entity of the plan, the same whatever order the query lists its links in. Unaliased links
 * of one table are told apart by what they ask for.
 */
export function entityIdentities({ entities }: ColumnPlan): string[] {
  const attributes = entities.map(attributeSet);

  return entities.map((entity, index) => {
    if (index === 0) {
      return entity.entityName;
    }
    if (entity.alias) {
      return `${entity.entityName} as ${entity.alias}`;
    }

    const alike = entities
      .map((_, at) => at)
      .filter(at => at > 0 && !entities[at].alias && entities[at].entityName === entity.entityName)
      .sort((a, b) => attributes[a].localeCompare(attributes[b]) || a - b);

    return `${entity.entityName}#${alike.indexOf(index)}`;
  });
}

/**
 * The columns a query asks for: two queries with the same text here show the same columns. Conditions, sorting,
 * `top` and the order of attributes and links are not part of it.
 */
export function columnSetOf(plan: ColumnPlan): string {
  const names = entityIdentities(plan);

  return JSON.stringify([plan.aggregate, ...plan.entities
    .map((entity, index) => JSON.stringify([names[index], entity.allAttributes, attributeSet(entity)]))
    .sort()]);
}
