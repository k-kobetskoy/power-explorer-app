import { LinkEntityResponseModel, RelationshipModel, RelationshipType } from 'src/app/models/incoming/link/link-entity-response-model';
import { matchRank } from '../helpers/suggestions';

/** Which list the Entity field offers. Form state only, never written to the node or the XML. */
export type EntityListMode = 'relationships' | 'all';

/** What the form last did to From and To, until the user edits them or another node is selected. */
export type JoinNote = 'filled' | 'restored' | 'cleared' | 'changed' | null;

/** What leaving an N:N pair did to it: Intersect was cleared, and the link to the target was removed or kept. */
export interface PairDissolved {
  target: string;
  removedEmptyLink: boolean;
  keptLink: boolean;
}

/**
 * `N:N` is a pair of links: the intersect link (`junction`) with the link to the target under it.
 * `N:N half` is the target link alone, offered to a link that already sits under the intersect link.
 */
export type RelationKind = '1:N' | 'N:1' | 'N:N' | 'N:N half';

/** The name, from and to of one link-entity. */
export interface JoinColumns {
  entity: string;
  from: string;
  to: string;
}

/** A relationship of the parent entity, as the link-entity attributes it would fill. */
export interface RelationOption {
  relation: RelationshipModel;
  kind: RelationKind;
  /** The entity on the linked side: the `name` of the link-entity. */
  entity: string;
  /** Column of the linked entity. */
  from: string;
  /** Column of the parent entity. */
  to: string;
  /** N:N only: the intersect link, whose `to` is the primary key of the parent entity. */
  junction?: JoinColumns;
}

/** The primary key column of an entity, when it is known. */
export type PrimaryKeyOf = (entityName: string) => string | undefined;

/** The join of the link the option belongs to: the intersect link for N:N, the link itself for the others. */
export function nodeJoin(option: RelationOption): JoinColumns {
  return option.kind === 'N:N' ? option.junction! : { entity: option.entity, from: option.from, to: option.to };
}

/** The join of the link to the target, the one under the intersect link. */
export function targetJoin(option: RelationOption): JoinColumns {
  return { entity: option.entity, from: option.from, to: option.to };
}

/**
 * The options a parent entity offers. An N:N option needs the primary keys of both entities: without them
 * the pair cannot be written, so the option is not offered.
 */
export function relationOptions(relationships: LinkEntityResponseModel, primaryKeyOf: PrimaryKeyOf = () => undefined):
  { oneToMany: RelationOption[]; manyToOne: RelationOption[]; manyToMany: RelationOption[] } {
  return {
    manyToMany: manyToManyOptions(relationships, primaryKeyOf),
    oneToMany: (relationships?.OneToManyRelationships ?? []).map(relation => ({
      relation, kind: '1:N' as const,
      entity: relation.ReferencingEntityName, from: relation.ReferencingAttribute ?? '', to: relation.ReferencedAttribute ?? ''
    })),
    manyToOne: (relationships?.ManyToOneRelationships ?? []).map(relation => ({
      relation, kind: 'N:1' as const,
      entity: relation.ReferencedEntityName, from: relation.ReferencedAttribute ?? '', to: relation.ReferencingAttribute ?? ''
    }))
  };
}

const same = (a: string, b: string) => (a ?? '').toLowerCase() === (b ?? '').toLowerCase();

const entityKey = (option: RelationOption) => (option.entity ?? '').toLowerCase();
const relationKey = (option: RelationOption) => (option.relation?.SchemaName ?? '').toLowerCase();

/** A copy in the order of the entity names, and of the relationship names for the same entity. */
export function sortRelations(options: RelationOption[]): RelationOption[] {
  const compare = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
  return [...options].sort((a, b) => compare(entityKey(a), entityKey(b)) || compare(relationKey(a), relationKey(b)));
}

/**
 * The options that match the search text (lower case), best match first: the entity is the text, starts with it,
 * contains it, and last an option that matches only by its relationship, From, To or intersect entity.
 * Within a rank the order of `options` stays.
 */
export function rankRelations(options: RelationOption[], text: string): RelationOption[] {
  const ranks: RelationOption[][] = [[], [], [], []];
  const otherParts = (option: RelationOption) => [option.relation?.SchemaName, option.from, option.to, option.junction?.entity, option.junction?.from];

  for (const option of options) {
    const rank = matchRank(option.entity, text) ?? (otherParts(option).some(part => (part ?? '').toLowerCase().includes(text)) ? 3 : undefined);
    if (rank !== undefined) {
      ranks[rank].push(option);
    }
  }

  return ranks.flat();
}

/**
 * How many options of each group fit a limit: the groups share it equally, and a group that has less than
 * its share leaves the rest to the others, in the order of the groups.
 */
export function distributeLimit(counts: number[], limit: number): number[] {
  const taken = counts.map(() => 0);
  let remaining = limit;
  let open = counts.map((count, index) => index).filter(index => counts[index] > 0);

  while (remaining > 0 && open.length) {
    const share = Math.max(1, Math.floor(remaining / open.length));
    for (const index of open) {
      const amount = Math.min(share, counts[index] - taken[index], remaining);
      taken[index] += amount;
      remaining -= amount;
    }
    open = open.filter(index => taken[index] < counts[index]);
  }

  return taken;
}

/** One option per direction: a relationship of an entity with itself gives two. */
function manyToManyOptions(relationships: LinkEntityResponseModel, primaryKeyOf: PrimaryKeyOf): RelationOption[] {
  const parent = relationships?.LogicalName ?? '';
  const parentKey = parent ? primaryKeyOf(parent) : undefined;
  const options: RelationOption[] = [];

  for (const relation of relationships?.ManyToManyRelationships ?? []) {
    const sides = [
      { own: relation.Entity1LogicalName, ownColumn: relation.Entity1IntersectAttribute, other: relation.Entity2LogicalName, otherColumn: relation.Entity2IntersectAttribute },
      { own: relation.Entity2LogicalName, ownColumn: relation.Entity2IntersectAttribute, other: relation.Entity1LogicalName, otherColumn: relation.Entity1IntersectAttribute }
    ];

    for (const side of sides) {
      const targetKey = primaryKeyOf(side.other);
      if (!parentKey || !targetKey || !same(side.own, parent)) {
        continue;
      }

      options.push({
        relation: {
          SchemaName: relation.SchemaName, RelationshipType: RelationshipType.ManyToMany,
          ReferencingEntityName: relation.IntersectEntityName, ReferencingAttribute: side.ownColumn,
          ReferencingEntityNavigationPropertyName: '',
          ReferencedEntityName: parent, ReferencedAttribute: parentKey,
          ReferencedEntityNavigationPropertyName: ''
        },
        kind: 'N:N',
        entity: side.other, from: targetKey, to: side.otherColumn,
        junction: { entity: relation.IntersectEntityName, from: side.ownColumn, to: parentKey }
      });
    }
  }

  return options;
}

/**
 * What a link under an intersect link can pick: the target side of the N:N relationships of the entity
 * above the intersect link that go through it. `grandparentOptions` are the N:N options of that entity,
 * `intersect` is the intersect link as the node holds it.
 */
export function secondHalves(grandparentOptions: RelationOption[], intersect: JoinColumns): RelationOption[] {
  return grandparentOptions
    .filter(option => option.kind === 'N:N' && matches(option.junction!, intersect.entity, intersect.from, intersect.to))
    .map(option => ({ ...option, kind: 'N:N half' as const }));
}

function matches(join: JoinColumns, name: string, from: string, to: string): boolean {
  return same(join.entity, name) && same(join.from, from) && same(join.to, to);
}

/** The relationship that gives exactly this name, from and to; null when there is none. */
export function findMatch(options: RelationOption[], name: string, from: string, to: string): RelationOption | null {
  return name ? options.find(option => matches(nodeJoin(option), name, from, to)) ?? null : null;
}

/**
 * The remembered relationship, when it is still one to go back to: the entity is the one of the link and
 * the parent still offers it (another parent entity does not).
 */
export function offeredRelation(options: RelationOption[], remembered: RelationOption | null | undefined, name: string): RelationOption | null {
  const offered = remembered && same(nodeJoin(remembered).entity, name) && options.some(option => option.kind === remembered.kind
    && option.relation.SchemaName === remembered.relation.SchemaName && same(nodeJoin(option).entity, nodeJoin(remembered).entity));
  return offered ? remembered : null;
}

/** The list a form opens on, from the state of its node. A broken relationship that can be restored keeps Relationships. */
export function defaultMode(parentIsValid: boolean, name: string, match: RelationOption | null, remembered: RelationOption | null = null): EntityListMode {
  if (name) {
    return match || remembered ? 'relationships' : 'all';
  }

  return parentIsValid ? 'relationships' : 'all';
}

/** Why the relationships of the parent are not there, in the order the reasons are checked. `none`: they are there. */
export type RelationshipsUnavailable = 'no-environment' | 'parent-not-checked' | 'parent-invalid' | 'loading' | 'load-failed' | 'none';

export interface RelationshipsState {
  hasEnvironment: boolean;
  /** The name of the parent could not be checked: the check failed, the name may be right. */
  parentCouldNotCheck: boolean;
  parentIsValid: boolean;
  loading: boolean;
  /** The last request of the relationships failed. */
  failed: boolean;
}

export function relationshipsUnavailable(state: RelationshipsState): RelationshipsUnavailable {
  if (!state.hasEnvironment) return 'no-environment';
  if (state.parentCouldNotCheck) return 'parent-not-checked';
  if (!state.parentIsValid) return 'parent-invalid';
  if (state.loading) return 'loading';
  return state.failed ? 'load-failed' : 'none';
}

export const NO_ENVIRONMENT_TEXT = 'Connect to an environment to load the relationships.';

export const relationshipsFailedText = (parent: string) =>
  `Could not load the relationships of ${parent}. Use Reload metadata at the top of the panel to try again.`;

export const parentNotCheckedText = (mode: EntityListMode) => mode === 'relationships'
  ? 'The parent entity could not be checked, so there are no relationships to offer. Use Reload metadata at the top of the panel to try again, or switch to All entities.'
  : 'The parent entity could not be checked, so To has no columns to offer. Use Reload metadata at the top of the panel to try again.';

export const parentInvalidText = (mode: EntityListMode) => mode === 'relationships'
  ? 'The parent has no valid entity yet, so there are no relationships. Set the parent first, or switch to All entities.'
  : 'The parent has no valid entity yet, so To has no columns to offer. Set the parent first.';

export interface JoinCardInput {
  mode: EntityListMode;
  parentName: string;
  parentIsValid: boolean;
  loading: boolean;
  /** Absent: there is an environment, and the checks and loads went well. */
  hasEnvironment?: boolean;
  parentCouldNotCheck?: boolean;
  relationshipsFailed?: boolean;
  name: string;
  from: string;
  to: string;
  options: RelationOption[];
  note: JoinNote;
  /** The relationship the node was last on, see LinkRelationMemory. */
  remembered?: RelationOption | null;
  /** The link to the target of an N:N option sits under this link. Read when the node is the intersect link. */
  targetLinkPresent?: boolean;
  /** What the last change did to the pair this node was the intersect link of. */
  dissolved?: PairDissolved | null;
}

export interface JoinCard {
  /** `warning` is the state of a broken relationship; everything else is calm. */
  tone: 'muted' | 'warning';
  icon: string | null;
  text: string;
  /** `{entity}.{from} = {parent}.{to}`; absent while the link has no entity. */
  join: { left: { entity: string; column: string }; right: { entity: string; column: string } } | null;
  spinner: boolean;
  /** Puts From and To back to the remembered relationship; present on the broken-relationship card only. */
  restore: { option: RelationOption; ariaLabel: string; tooltip: string } | null;
  /** Adds the missing link to the target under an intersect link; present on that card only. */
  add: { option: RelationOption; ariaLabel: string; tooltip: string } | null;
}

const PICK_ENTITY_TEXT = 'Pick an entity, then set From and To yourself.';

/** What the card under the Entity field says about the state of the join. */
export function describeJoin(input: JoinCardInput): JoinCard {
  const { name, from, to, note } = input;
  // The same name as the label of To
  const parent = input.parentName || 'parent';
  const join = name ? {
    left: { entity: name, column: from },
    right: { entity: parent, column: to }
  } : null;
  const card = (icon: string | null, text: string, spinner = false): JoinCard => ({ tone: 'muted', icon, text, join, spinner, restore: null, add: null });

  const dissolved = input.dissolved;
  const columns = dissolved ? 'From, To and Intersect' : 'From and To';
  const aboutTarget = dissolved ? (dissolved.removedEmptyLink ? ` The empty link to ${dissolved.target} was removed.`
    : dissolved.keptLink ? ` The link to ${dissolved.target} under it is kept.` : '') : '';

  if (note === 'cleared') {
    return card('lucideRotateCcw', `Entity cleared, so ${columns} were cleared too. Alias, link type and the nodes under this link are kept.${aboutTarget}`);
  }

  if (note === 'changed') {
    return card('lucideRotateCcw', `Entity changed, so ${columns} were cleared.${aboutTarget}`);
  }

  const unavailable = relationshipsUnavailable({
    hasEnvironment: input.hasEnvironment !== false, parentCouldNotCheck: !!input.parentCouldNotCheck,
    parentIsValid: input.parentIsValid, loading: input.loading, failed: !!input.relationshipsFailed
  });
  // Without a name there is nothing to say about the relationships in All entities: the user picks the entity
  const pickEntity = input.mode === 'all' && !name;

  switch (unavailable) {
    case 'no-environment': return pickEntity ? card('lucideInfo', PICK_ENTITY_TEXT) : card('lucideInfo', NO_ENVIRONMENT_TEXT);
    case 'parent-not-checked': return card('lucideInfo', parentNotCheckedText(input.mode));
    case 'parent-invalid': return card('lucideInfo', parentInvalidText(input.mode));
    case 'loading': return card(null, `Loading relationships of ${input.parentName}…`, true);
    case 'load-failed': return pickEntity ? card('lucideInfo', PICK_ENTITY_TEXT) : card('lucideInfo', relationshipsFailedText(parent));
  }

  if (!name) {
    return card('lucideInfo', input.mode === 'relationships'
      ? 'Pick a relationship to fill From and To.'
      : PICK_ENTITY_TEXT);
  }

  const match = findMatch(input.options, name, from, to);
  if (match?.kind === 'N:N') {
    return manyToManyCard(match, input.targetLinkPresent, name, parent, card);
  }

  if (match) {
    const bothLinks = match.kind === 'N:N half';
    const filled = bothLinks ? ' · filled both links' : ' · filled From and To';
    const kind = bothLinks ? `N:N via ${match.junction!.entity}` : match.kind;
    const removed = dissolved?.removedEmptyLink ? `, removed the empty link to ${dissolved.target}` : dissolved?.keptLink ? `, the link to ${dissolved.target} under it is kept` : '';
    return card('lucideLink2', `${match.relation.SchemaName} · ${kind}${note === 'filled' ? filled + removed : note === 'restored' ? ' · restored From and To' : ''}`);
  }

  // The user picked a relationship of this entity and then changed From or To. A relationship the parent
  // no longer has (another parent entity) is not one to go back to.
  const remembered = offeredRelation(input.options, input.remembered, name);
  if (remembered) {
    const schemaName = remembered.relation.SchemaName;
    const rememberedJoin = nodeJoin(remembered);
    return {
      ...card('peIconWarning', `From and To no longer match ${schemaName}.`),
      tone: 'warning',
      restore: {
        option: remembered,
        ariaLabel: `Restore From and To of ${schemaName}`,
        tooltip: `Back to ${rememberedJoin.entity}.${rememberedJoin.from} = ${parent}.${rememberedJoin.to}`
      }
    };
  }

  if (!input.options.some(option => same(nodeJoin(option).entity, name))) {
    return card('lucideUnlink2', `No relationship between ${name} and ${input.parentName}. Set From and To yourself.`);
  }

  return card('lucideUnlink2', `No relationship of ${name} uses these columns.`);
}

/** The card of the intersect link of an N:N pair. */
function manyToManyCard(match: RelationOption, targetLinkPresent: boolean | undefined, name: string, parent: string,
  card: (icon: string | null, text: string, spinner?: boolean) => JoinCard): JoinCard {
  const schemaName = match.relation.SchemaName;
  if (targetLinkPresent) {
    return card('lucideLink2', `${schemaName} · N:N · intersect table of ${parent} and ${match.entity}`);
  }

  return {
    ...card('lucideLink2', `${schemaName} · N:N · no link to ${match.entity} under this table`),
    add: {
      option: match,
      ariaLabel: `Add link to ${match.entity} under ${name}`,
      tooltip: `Adds ${match.entity}.${match.from} = ${name}.${match.to}`
    }
  };
}
