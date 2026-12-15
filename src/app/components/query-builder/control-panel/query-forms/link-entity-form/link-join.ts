import { LinkEntityResponseModel, RelationshipModel } from 'src/app/models/incoming/link/link-entity-response-model';

/** Which list the Entity field offers. Form state only, never written to the node or the XML. */
export type EntityListMode = 'relationships' | 'all';

/** What the form last did to From and To, until the user edits them or another node is selected. */
export type JoinNote = 'filled' | 'restored' | 'cleared' | 'changed' | null;

/** A relationship of the parent entity, as the link-entity attributes it would fill. */
export interface RelationOption {
  relation: RelationshipModel;
  kind: '1:N' | 'N:1';
  /** The entity on the linked side: the `name` of the link-entity. */
  entity: string;
  /** Column of the linked entity. */
  from: string;
  /** Column of the parent entity. */
  to: string;
}

export function relationOptions(relationships: LinkEntityResponseModel): { oneToMany: RelationOption[]; manyToOne: RelationOption[] } {
  return {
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

/** The relationship that gives exactly this name, from and to; null when there is none. */
export function findMatch(options: RelationOption[], name: string, from: string, to: string): RelationOption | null {
  return name ? options.find(option => same(option.entity, name) && same(option.from, from) && same(option.to, to)) ?? null : null;
}

/**
 * The remembered relationship, when it is still one to go back to: the entity is the one of the link and
 * the parent still offers it (another parent entity does not).
 */
export function offeredRelation(options: RelationOption[], remembered: RelationOption | null, name: string): RelationOption | null {
  const offered = remembered && same(remembered.entity, name) && options.some(option => option.kind === remembered.kind
    && option.relation.SchemaName === remembered.relation.SchemaName && same(option.entity, remembered.entity));
  return offered ? remembered : null;
}

/** The list a form opens on, from the state of its node. A broken relationship that can be restored keeps Relationships. */
export function defaultMode(parentIsValid: boolean, name: string, match: RelationOption | null, remembered: RelationOption | null = null): EntityListMode {
  if (name) {
    return match || remembered ? 'relationships' : 'all';
  }

  return parentIsValid ? 'relationships' : 'all';
}

export interface JoinCardInput {
  mode: EntityListMode;
  parentName: string;
  parentIsValid: boolean;
  loading: boolean;
  name: string;
  from: string;
  to: string;
  options: RelationOption[];
  note: JoinNote;
  /** The relationship the node was last on, see LinkRelationMemory. */
  remembered?: RelationOption | null;
}

export interface JoinCard {
  /** `warning` is the state of a broken relationship; everything else is calm. */
  tone: 'muted' | 'warning';
  icon: string;
  text: string;
  /** `{entity}.{from} = {parent}.{to}`; absent while the link has no entity. */
  join: { left: { entity: string; column: string }; right: { entity: string; column: string } } | null;
  spinner: boolean;
  /** Puts From and To back to the remembered relationship; present on the broken-relationship card only. */
  restore: { option: RelationOption; ariaLabel: string; tooltip: string } | null;
}

/** What the card under the Entity field says about the state of the join. */
export function describeJoin(input: JoinCardInput): JoinCard {
  const { name, from, to, note } = input;
  // The same name as the label of To
  const parent = input.parentName || 'parent';
  const join = name ? {
    left: { entity: name, column: from },
    right: { entity: parent, column: to }
  } : null;
  const card = (icon: string, text: string, spinner = false): JoinCard => ({ tone: 'muted', icon, text, join, spinner, restore: null });

  if (note === 'cleared') {
    return card('lucideRotateCcw', 'Entity cleared, so From and To were cleared too. Alias, link type and the nodes under this link are kept.');
  }

  if (note === 'changed') {
    return card('lucideRotateCcw', 'Entity changed, so From and To were cleared.');
  }

  if (!input.parentIsValid) {
    return card('lucideInfo', input.mode === 'relationships'
      ? 'The parent has no valid entity yet, so there are no relationships. Set the parent first, or switch to All entities.'
      : 'The parent has no valid entity yet, so To has no columns to offer. Set the parent first.');
  }

  if (input.loading) {
    return card(null, `Loading relationships of ${input.parentName}…`, true);
  }

  if (!name) {
    return card('lucideInfo', input.mode === 'relationships'
      ? 'Pick a relationship to fill From and To.'
      : 'Pick an entity, then set From and To yourself.');
  }

  const match = findMatch(input.options, name, from, to);
  if (match) {
    return card('lucideLink2', `${match.relation.SchemaName} · ${match.kind}${note === 'filled' ? ' · filled From and To' : note === 'restored' ? ' · restored From and To' : ''}`);
  }

  // The user picked a relationship of this entity and then changed From or To. A relationship the parent
  // no longer has (another parent entity) is not one to go back to.
  const remembered = offeredRelation(input.options, input.remembered, name);
  if (remembered) {
    const schemaName = remembered.relation.SchemaName;
    return {
      ...card('lucideTriangleAlert', `From and To no longer match ${schemaName}.`),
      tone: 'warning',
      restore: {
        option: remembered,
        ariaLabel: `Restore From and To of ${schemaName}`,
        tooltip: `Back to ${remembered.entity}.${remembered.from} = ${parent}.${remembered.to}`
      }
    };
  }

  if (!input.options.some(option => same(option.entity, name))) {
    return card('lucideUnlink2', `No relationship between ${name} and ${input.parentName}. Set From and To yourself.`);
  }

  return card('lucideUnlink2', `No relationship of ${name} uses these columns.`);
}
