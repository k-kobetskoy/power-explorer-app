import { EnvironmentModel } from 'src/app/models/environment-model';

/** Saved environments have no id and unique name; discovered ones do */
export type SearchableEnvironment = EnvironmentModel & { id?: string; uniqueName?: string };

/** Case-insensitive substring match on the names, the id and the address */
export function matchesSearch(environment: SearchableEnvironment, term: string): boolean {
  const needle = (term ?? '').trim().toLowerCase();
  const { friendlyName, uniqueName, urlName, id, url } = environment;
  return !needle || [friendlyName, uniqueName, urlName, id, url].some(value => value?.toLowerCase().includes(needle));
}
