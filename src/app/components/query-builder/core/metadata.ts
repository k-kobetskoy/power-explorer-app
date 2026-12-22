/** What validate may know about the environment: a plain snapshot, the rules never load anything themselves. */
import { AttributeModel } from '../../../models/incoming/attrubute/attribute-model';
import { EntityModel } from '../../../models/incoming/environment/entity-model';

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

export interface Metadata {
  entities(): Lookup<readonly EntityModel[]>;
  columns(entityName: string): Lookup<readonly AttributeModel[]>;
  joinColumns(entityName: string): Lookup<JoinColumns>;
  hierarchyKeys(entityName: string): Lookup<readonly string[]>;
}

export type MetadataKey =
  | { readonly kind: 'entities' }
  | { readonly kind: 'columns' | 'joinColumns' | 'hierarchyKeys'; readonly entityName: string };

/** A list the rules asked for and did not get: it is missing, on its way or failed. */
export type MetadataNeed = MetadataKey & {
  /** The nodes whose rules asked for it. */
  readonly nodeIds: readonly string[];
};

export function metadataKeyId(key: MetadataKey): string {
  return key.kind === 'entities' ? key.kind : `${key.kind}|${key.entityName}`;
}

const none = { state: 'none' } as const;

/** The metadata of an app with no active environment. */
export const NO_METADATA: Metadata = {
  entities: () => none,
  columns: () => none,
  joinColumns: () => none,
  hierarchyKeys: () => none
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
