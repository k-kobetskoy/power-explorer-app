import { EntityNames, entityNamesOf } from '../../../core/entity-names';
import { ModelNode, attributeValue } from '../../../core/model-node';
import { TreeIndex } from '../../../core/tree-index';
import { AttributeNames } from '../../../models/constants/attribute-names';
import { isInsideLinkSite, matchedLinks } from '../../../models/entity-name-rule';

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

const mainName = (index: TreeIndex): string => (index.main && attributeValue(index.main, AttributeNames.entityName)) ?? '';
const nameOfModelNode = (link: ModelNode): LinkName => ({
  name: attributeValue(link, AttributeNames.linkEntity)?.trim() ?? '',
  alias: attributeValue(link, AttributeNames.linkAlias)?.trim() ?? ''
});
const NO_TABLE = 'No entity selected yet';

/** How many of the links share each value, ignoring case when asked to: SQL does not tell aliases apart by case. */
function countBy(links: LinkName[], key: (link: LinkName) => string): Map<string, number> {
  const counts = new Map<string, number>();
  links.map(key).filter(value => value).forEach(value => counts.set(value, (counts.get(value) ?? 0) + 1));
  return counts;
}

/**
 * The link entries of the Entity list: every link that can be named, and what to say about those that cannot be chosen.
 * `allLinks` also has those that cannot be named: an alias can be shared with one of them.
 * `matched` has the links Dataverse looks in for a name. Some of them cannot be named, but they still take names.
 * `readOf` gives the link that an alias of several links means, or null when it means none.
 * `repeatedBy` gives the alias, used twice, that makes Dataverse reject a value, or null.
 * `isOrder` tells whether the list is for an order: only there the name of the main entity can mean an alias.
 */
function linkChoices(
  links: LinkName[], allLinks: LinkName[], matched: LinkName[], main: string, readOf: (alias: string) => LinkName | null,
  repeatedBy: (value: string) => string | null, isOrder: boolean
): { choices: EntityChoice[]; notes: string[] } {
  const aliasCounts = countBy(allLinks, link => link.alias.toLowerCase());
  const nameCounts = countBy(links, link => link.name);
  const matchedNameCounts = countBy(matched, link => link.name);
  const listedAliases = new Set(links.map(link => link.alias));
  // An alias wins over the name of a link without one, whether or not the link with the alias is listed (PER-414)
  const takenByAlias = new Set(matched.map(link => link.alias).filter(alias => alias));
  const unaliasedCounts = countBy(links.filter(link => !link.alias), link => link.name);
  const notes: string[] = [];
  const shownAmbiguous = new Set<string>();
  const choices: EntityChoice[] = [];
  // A disabled entry for a name must not share its value with the entry of an alias. The name of the main entity
  // means the main entity, so the entry of a link must not show as the selected one (PER-413)
  const blockedValue = (name: string): string =>
    listedAliases.has(name) || name === main ? `#name-${choices.length}` : name;

  for (const { name, alias } of links) {
    if (alias) {
      // A condition reads the main entity by this name (PER-428)
      if (!isOrder && alias === main) {
        if (!shownAmbiguous.has(`main:${alias}`)) {
          shownAmbiguous.add(`main:${alias}`);
          choices.push({ value: blockedValue(alias), label: alias, description: 'Same name as the main entity', disabled: true });
          notes.push(`${alias} is also the name of the main entity. Set another alias on the link to choose it here.`);
        }
        continue;
      }

      const sameAlias = aliasCounts.get(alias.toLowerCase()) ?? 0;
      if (sameAlias <= 1) {
        choices.push({ value: alias, label: alias, description: name || NO_TABLE, disabled: !name });
        continue;
      }

      const read = readOf(alias);
      const key = read ? `read:${alias}` : `alias:${alias.toLowerCase()}`;
      if (!shownAmbiguous.has(key)) {
        shownAmbiguous.add(key);
        choices.push(read
          ? { value: alias, label: alias, description: read.name || NO_TABLE, disabled: !read.name }
          : { value: alias, label: alias, description: `${sameAlias} links with this alias`, disabled: true });
      }
      continue;
    }

    if (!name) {
      // No value that the list or the field could mistake for another entry: this one cannot be chosen
      choices.push({ value: `#new-link-${choices.length}`, label: 'New link', description: NO_TABLE, disabled: true });
    } else if (((name === main ? nameCounts : matchedNameCounts).get(name) ?? 0) > 1) {
      if (!shownAmbiguous.has(`name:${name}`)) {
        shownAmbiguous.add(`name:${name}`);
        const unaliased = unaliasedCounts.get(name) ?? 0;
        if (unaliased > 1) {
          choices.push({ value: blockedValue(name), label: name, description: `${unaliased} links without an alias`, disabled: true });
          notes.push(`${unaliased} links to ${name} have no alias. Set an alias on one of them to choose it here.`);
        } else {
          choices.push({ value: blockedValue(name), label: name, description: 'Same table as another link', disabled: true });
          notes.push(`More than one link goes to ${name}. Set an alias on the link that has none to choose it here.`);
        }
      }
    } else if (name === main) {
      choices.push({ value: blockedValue(name), label: name, description: 'Same name as the main entity', disabled: true });
      notes.push(`${name} is also the name of the main entity. Set an alias on the link to choose it here.`);
    } else if (takenByAlias.has(name)) {
      choices.push({ value: blockedValue(name), label: name, description: 'Same name as another alias', disabled: true });
      notes.push(`${name} is also the alias of another link. Set an alias on the link that has none to choose it here.`);
    } else {
      choices.push({ value: name, label: name, description: 'No alias', disabled: false });
    }
  }

  for (const choice of choices) {
    const repeated = choice.disabled ? null : repeatedBy(choice.value);
    if (repeated) {
      choice.disabled = true;
      choice.description = `Alias ${repeated} is used twice`;
      notes.push(`${repeated} is the alias of more than one link-entity. Set another alias on one of them to choose ${choice.label} here.`);
    }
  }

  return { choices, notes };
}

const matchedNames = (index: TreeIndex, names: EntityNames): LinkName[] => {
  const matched = new Set(matchedLinks(index.links.map(link => names.siteOf(link))));
  return index.links.filter(link => matched.has(names.siteOf(link))).map(nameOfModelNode);
};

const readOfShared = (names: EntityNames, holder: ModelNode) => (alias: string): LinkName | null => {
  const link = names.findShared(holder, alias);
  return link && nameOfModelNode(link);
};

/**
 * The entries of the Entity list for a condition or an order.
 * An entry is disabled when choosing it would give a query that Dataverse rejects.
 */
export function entityChoices(index: TreeIndex, node: ModelNode): EntityChoices {
  const names = entityNamesOf(index);
  if (isInsideLinkSite(names.siteOf(node))) {
    const { name } = nameOfModelNode(index.ownerOf.get(node.id)!);
    const own: EntityChoice = { value: '', label: name || 'This link', description: name ? 'This link' : NO_TABLE, disabled: false };
    return { own, ownText: name ? `${name} (this link)` : 'This link', links: [], notes: [] };
  }

  const main = mainName(index);
  const own: EntityChoice = { value: '', label: main || NO_TABLE, description: 'Main entity', disabled: false };
  const { choices, notes } = linkChoices(
    names.linksNamedBy(node).map(nameOfModelNode), index.links.map(nameOfModelNode), matchedNames(index, names), main,
    readOfShared(names, node), value => names.repeatedAlias(node, value), node.tag === 'order');
  return { own, ownText: main ? `${main} (main entity)` : 'Main entity', links: choices, notes };
}

/** The closed field for a value: `c (contact)` for a link with an alias, the value itself for anything else. */
export function entityFieldText(value: string, choices: EntityChoices, index: TreeIndex, node: ModelNode): string {
  if (!value) {
    return choices.ownText;
  }

  const named = entityNamesOf(index).find(node, value);
  const link = named?.tag === 'link-entity' ? nameOfModelNode(named) : null;
  return link?.alias === value && link.name ? `${value} (${link.name})` : value;
}

/**
 * What a link is called in `entityname`: its alias, or its table when it has none. Null when the link cannot be
 * chosen unambiguously: it has no table or alias yet, another link has the same table, or the alias means another link.
 */
export function linkReference(index: TreeIndex, holder: ModelNode, link: ModelNode): string | null {
  const names = entityNamesOf(index);
  const links = names.linksNamedBy(holder).map(nameOfModelNode);
  const allLinks = index.links.map(nameOfModelNode);
  const main = mainName(index);
  const { name, alias } = nameOfModelNode(link);
  const repeatedBy = (value: string) => names.repeatedAlias(holder, value);
  const { choices } = linkChoices(
    links, allLinks, matchedNames(index, names), main, readOfShared(names, holder), repeatedBy, holder.tag === 'order');
  const choice = choices.find(candidate => !candidate.disabled && candidate.value === (alias || name));
  if (!choice) {
    return null;
  }
  const isShared = !!alias && allLinks.filter(other => other.alias.toLowerCase() === alias.toLowerCase()).length > 1;
  // The entry with this value can be another link: the value must lead back to this one
  const read = isShared ? names.findShared(holder, alias) : names.find(holder, choice.value);
  return read === link ? choice.value : null;
}
