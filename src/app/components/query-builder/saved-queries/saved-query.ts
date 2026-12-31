import { EnvironmentModel } from 'src/app/models/environment-model';
import { isSameEnvironment, parseEnvironmentUrl } from 'src/app/services/environment-url';

/** For names of queries and of folders */
export const MAX_NAME_LENGTH = 100;

/** Kept with the query as address and name: another device may not know the environment */
export interface SavedEnvironment {
  url: string;
  name: string;
}

/** What makes a name unique, ignoring case */
export interface QueryPlace {
  /** Null for a query saved without a connection: it is shown in every environment */
  environment: SavedEnvironment | null;
  /** Empty without a folder */
  folder: string;
  name: string;
}

export interface SavedQuery extends QueryPlace {
  id: string;
  /** Goes up with each change of the text, so a tab can tell that another one saved the query meanwhile */
  revision: number;
  xml: string;
  modifiedAt: number;
}

export function savedEnvironment(environment: EnvironmentModel | null): SavedEnvironment | null {
  if (!environment) return null;
  return { url: parseEnvironmentUrl(environment.apiUrl)?.url ?? environment.url, name: environment.friendlyName };
}

export function sameEnvironment(first: SavedEnvironment | null, second: SavedEnvironment | null): boolean {
  if (!first || !second) return first === second;
  return isSameEnvironment({ apiUrl: first.url }, { apiUrl: second.url });
}

/** The same string for environments that are the same, empty for none */
export function environmentKey(environment: SavedEnvironment | null): string {
  return environment ? parseEnvironmentUrl(environment.url)?.url ?? environment.url : '';
}

export function sameText(first: string, second: string): boolean {
  return first.toLocaleLowerCase() === second.toLocaleLowerCase();
}

export function findNameHolder(queries: readonly SavedQuery[], place: QueryPlace, exceptId?: string): SavedQuery | undefined {
  return queries.find(query => query.id !== exceptId && sameText(query.name, place.name)
    && sameText(query.folder, place.folder) && sameEnvironment(query.environment, place.environment));
}

/** Whether a query outside of `ids` has the folder in one of the environments */
export function isFolderTaken(queries: readonly SavedQuery[], ids: readonly string[], folder: string,
  environments: readonly (SavedEnvironment | null)[]): boolean {
  return queries.some(query => !ids.includes(query.id) && sameText(query.folder, folder)
    && environments.some(environment => sameEnvironment(query.environment, environment)));
}

/** A folder of one environment has one spelling: the one it has already */
export function folderSpelling(queries: readonly SavedQuery[], environment: SavedEnvironment | null, folder: string): string {
  const existing = queries.find(query => sameText(query.folder, folder) && sameEnvironment(query.environment, environment));
  return existing?.folder ?? folder;
}

/** The name of the place, or `Name (2)` when another query has it */
export function freeName(queries: readonly SavedQuery[], place: QueryPlace): string {
  let name = place.name;
  for (let number = 2; findNameHolder(queries, { ...place, name }); number++) {
    const suffix = ` (${number})`;
    name = place.name.slice(0, MAX_NAME_LENGTH - suffix.length).trimEnd() + suffix;
  }
  return name;
}

/** A record as it was stored, or null when it is not one */
export function toSavedQuery(value: unknown): SavedQuery | null {
  const { id, revision, name, folder, xml, environment, modifiedAt } = (value ?? {}) as Partial<SavedQuery>;
  const valid = typeof id === 'string' && Number.isFinite(revision) && typeof name === 'string' && typeof folder === 'string'
    && typeof xml === 'string' && Number.isFinite(modifiedAt)
    && (environment === null || (typeof environment?.url === 'string' && typeof environment.name === 'string'));
  return valid ? value as SavedQuery : null;
}
