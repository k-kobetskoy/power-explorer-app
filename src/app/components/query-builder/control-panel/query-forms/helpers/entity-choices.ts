import { entityNamesOf } from '../../../core/entity-names';
import { ModelNode, attributeValue } from '../../../core/model-node';
import { TreeIndex } from '../../../core/tree-index';
import { AttributeNames } from '../../../models/constants/attribute-names';
import { QueryNode } from '../../../models/query-node';
import { isInsideLink, linksNamedBy, mainEntityName } from '../../../services/column-owner';

/** One entry of the Entity list of a condition or an order. */
export interface EntityChoice {
  /** What goes into `entityname`. Empty for the first entry: the entity the node belongs to. */
  value: string;
  label: string;
  description: string;
  /** Dataverse cannot tell which entity this entry means, or the link has no table yet. */
  disabled: boolean;
}

export interface EntityChoices {
  /** The entity the node belongs to. Choosing it clears `entityname`. */
  own: EntityChoice;
  /** The text of the closed field while `entityname` is empty. */
  ownText: string;
  /** The link-entities, in tree order. Empty inside a link-entity: Dataverse rejects `entityname` there. */
  links: EntityChoice[];
  /** What to do about the entries that cannot be chosen: one line each, shown under the field. */
  notes: string[];
}

/** The table and the alias of a link-entity, trimmed. */
interface LinkName {
  name: string;
  alias: string;
}

const linkName = (link: QueryNode): string => link.findAttribute(AttributeNames.linkEntity)?.value$.value?.trim() ?? '';
const linkAlias = (link: QueryNode): string => link.findAttribute(AttributeNames.linkAlias)?.value$.value?.trim() ?? '';
const nameOfNode = (link: QueryNode): LinkName => ({ name: linkName(link), alias: linkAlias(link) });
const nameOfModelNode = (link: ModelNode): LinkName => ({
  name: attributeValue(link, AttributeNames.linkEntity)?.trim() ?? '',
  alias: attributeValue(link, AttributeNames.linkAlias)?.trim() ?? ''
});
const NO_TABLE = 'No entity selected yet';

/** How many of the links share each value, ignoring case when asked to: the aliases of a query are unique without case. */
function countBy(links: LinkName[], key: (link: LinkName) => string): Map<string, number> {
  const counts = new Map<string, number>();
  links.map(key).filter(value => value).forEach(value => counts.set(value, (counts.get(value) ?? 0) + 1));
  return counts;
}

/** The link entries of the Entity list: every link that can be named, and what to say about those that cannot be chosen. */
function linkChoices(links: LinkName[], main: string): { choices: EntityChoice[]; notes: string[] } {
  const aliasCounts = countBy(links, link => link.alias.toLowerCase());
  const nameCounts = countBy(links, link => link.name);
  const unaliasedCounts = countBy(links.filter(link => !link.alias), link => link.name);
  const notes: string[] = [];
  const shownAmbiguous = new Set<string>();
  const choices: EntityChoice[] = [];

  for (const { name, alias } of links) {
    if (alias) {
      const sameAlias = aliasCounts.get(alias.toLowerCase()) ?? 0;
      if (sameAlias <= 1) {
        choices.push({ value: alias, label: alias, description: name || NO_TABLE, disabled: !name });
      } else if (!shownAmbiguous.has(`alias:${alias.toLowerCase()}`)) {
        shownAmbiguous.add(`alias:${alias.toLowerCase()}`);
        choices.push({ value: alias, label: alias, description: `${sameAlias} links with this alias`, disabled: true });
      }
      continue;
    }

    if (!name) {
      // No value that the list or the field could mistake for another entry: this one cannot be chosen
      choices.push({ value: `#new-link-${choices.length}`, label: 'New link', description: NO_TABLE, disabled: true });
    } else if ((nameCounts.get(name) ?? 0) > 1) {
      if (!shownAmbiguous.has(`name:${name}`)) {
        shownAmbiguous.add(`name:${name}`);
        const unaliased = unaliasedCounts.get(name) ?? 0;
        if (unaliased > 1) {
          choices.push({ value: name, label: name, description: `${unaliased} links without an alias`, disabled: true });
          notes.push(`${unaliased} links to ${name} have no alias. Set an alias on one of them to choose it here.`);
        } else {
          choices.push({ value: name, label: name, description: 'Same table as another link', disabled: true });
          notes.push(`More than one link goes to ${name}. Set an alias on the link that has none to choose it here.`);
        }
      }
    } else if (name === main) {
      choices.push({ value: name, label: name, description: 'Same name as the main entity', disabled: true });
      notes.push(`${name} is also the name of the main entity. Set an alias on the link to choose it here.`);
    } else {
      choices.push({ value: name, label: name, description: 'No alias', disabled: false });
    }
  }

  return { choices, notes };
}

/**
 * The entries of the Entity list for a condition or an order, read from the tree as it is now.
 * An entry is disabled when choosing it would give a query that Dataverse rejects.
 */
export function entityChoices(node: QueryNode): EntityChoices {
  if (isInsideLink(node)) {
    const name = linkName(node.getParentEntity()!);
    const own: EntityChoice = { value: '', label: name || 'This link', description: name ? 'This link' : NO_TABLE, disabled: false };
    return { own, ownText: name ? `${name} (this link)` : 'This link', links: [], notes: [] };
  }

  const main = mainEntityName(node);
  const own: EntityChoice = { value: '', label: main || NO_TABLE, description: 'Main entity', disabled: false };
  const { choices, notes } = linkChoices(linksNamedBy(node).map(nameOfNode), main);
  return { own, ownText: main ? `${main} (main entity)` : 'Main entity', links: choices, notes };
}

/** The closed field for a value: `c (contact)` for a link with an alias, the value itself for anything else. */
export function entityFieldText(value: string, choices: EntityChoices, node: QueryNode): string {
  if (!value) {
    return choices.ownText;
  }

  const link = linksNamedBy(node).find(candidate => linkAlias(candidate) === value);
  return link && linkName(link) ? `${value} (${linkName(link)})` : value;
}

/**
 * What a link is called in `entityname`: its alias, or its table when it has none. Null when the link cannot be
 * chosen unambiguously: it has no table or alias yet, or another link has the same table.
 */
export function linkReference(index: TreeIndex, holder: ModelNode, link: ModelNode): string | null {
  const links = entityNamesOf(index).linksNamedBy(holder).map(nameOfModelNode);
  const main = (index.main && attributeValue(index.main, AttributeNames.entityName)) ?? '';
  const { name, alias } = nameOfModelNode(link);
  const choice = linkChoices(links, main).choices.find(candidate => !candidate.disabled && candidate.value === (alias || name));
  return choice?.value ?? null;
}
