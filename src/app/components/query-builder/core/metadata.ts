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

const none = { state: 'none' } as const;

/** The metadata of an app with no active environment. */
export const NO_METADATA: Metadata = {
  entities: () => none,
  columns: () => none,
  joinColumns: () => none,
  hierarchyKeys: () => none
};
