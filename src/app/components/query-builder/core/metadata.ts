/** What validate may know about the environment: a plain snapshot, the rules never load anything themselves. */
import { AttributeModel } from '../../../models/incoming/attrubute/attribute-model';
import { EntityModel } from '../../../models/incoming/environment/entity-model';
import { LinkEntityResponseModel } from '../../../models/incoming/link/link-entity-response-model';

export type Lookup<T> =
  /** There is no active environment: the rule passes. */
  | { readonly state: 'none' }
  /** Not asked for yet. */
  | { readonly state: 'missing' }
  /** Also while a sign-in is awaited. */
  | { readonly state: 'loading' }
  /** `message` is the error to show: "Could not check: ...". */
  | { readonly state: 'failed'; readonly message: string }
  | { readonly state: 'loaded'; readonly data: T };

export interface JoinColumns {
  readonly usable: readonly AttributeModel[];
  readonly unsupported: readonly AttributeModel[];
}

/** `DateTimeBehavior` of a date column (`DateOnly`, `UserLocal`, `TimeZoneIndependent`), by the logical name in lower case. */
export type DateBehaviors = Readonly<Record<string, { readonly behavior: string | undefined }>>;

/** A yearly change of the clock: the `week`th (5 is the last) `dayOfWeek` (0 is Sunday) of `month`, local time. */
export interface ClockChange {
  readonly month: number;
  readonly week: number;
  readonly dayOfWeek: number;
  readonly hour: number;
  readonly minute: number;
}

/** A `timezonerule` of Dataverse. The biases are in minutes, and UTC is the local time plus them. */
export interface TimeZoneRule {
  /** The local time the rule holds from, as `Date.parse` gives it for UTC. */
  readonly effectiveFrom: number;
  readonly bias: number;
  readonly standardBias: number;
  readonly daylightBias: number;
  /** Null without daylight time. */
  readonly toDaylight: ClockChange | null;
  readonly toStandard: ClockChange | null;
}

export interface Metadata {
  entities(): Lookup<readonly EntityModel[]>;
  /** Every column a query may name, also the ones the lists do not offer. */
  columns(entityName: string): Lookup<readonly AttributeModel[]>;
  joinColumns(entityName: string): Lookup<JoinColumns>;
  hierarchyKeys(entityName: string): Lookup<readonly string[]>;
  relationships(entityName: string): Lookup<LinkEntityResponseModel>;
  dateColumns(entityName: string): Lookup<DateBehaviors>;
  /** The rules of the time zone in the Dataverse settings of the user, the oldest first. */
  userTimeZone(): Lookup<readonly TimeZoneRule[]>;
}

export type MetadataKey =
  | { readonly kind: 'entities' | 'userTimeZone' }
  | { readonly kind: 'columns' | 'joinColumns' | 'hierarchyKeys' | 'relationships' | 'dateColumns'; readonly entityName: string };

/** A list the rules asked for and did not get: it is missing, on its way or failed. */
export type MetadataNeed = MetadataKey & {
  /** The nodes whose rules asked for it. */
  readonly nodeIds: readonly string[];
};

export function metadataKeyId(key: MetadataKey): string {
  return 'entityName' in key ? `${key.kind}|${key.entityName}` : key.kind;
}

const none = { state: 'none' } as const;

/** The metadata of an app with no active environment. */
export const NO_METADATA: Metadata = {
  entities: () => none,
  columns: () => none,
  joinColumns: () => none,
  hierarchyKeys: () => none,
  relationships: () => none,
  dateColumns: () => none,
  userTimeZone: () => none
};

type Named = { readonly logicalName: string };

// A loaded list never changes, so each of its indexes is built once
const byName = new WeakMap<readonly Named[], ReadonlyMap<string, Named>>();
const byLowerName = new WeakMap<readonly Named[], ReadonlyMap<string, Named>>();

function indexed<T extends Named>(
  cache: WeakMap<readonly Named[], ReadonlyMap<string, Named>>, list: readonly T[], keyOf: (name: string) => string
): ReadonlyMap<string, T> {
  let index = cache.get(list) as Map<string, T> | undefined;
  if (!index) {
    index = new Map<string, T>();
    for (const item of list) {
      const key = keyOf(item.logicalName);
      if (!index.has(key)) {
        index.set(key, item);
      }
    }
    cache.set(list, index);
  }
  return index;
}

/** The first item with exactly this logical name. */
export function findByName<T extends Named>(list: readonly T[], name: string): T | undefined {
  return indexed(byName, list, itemName => itemName).get(name);
}

/** The first item with this logical name in any case. */
export function findByNameInAnyCase<T extends Named>(list: readonly T[], name: string): T | undefined {
  return indexed(byLowerName, list, itemName => itemName.toLowerCase()).get(name.toLowerCase());
}
