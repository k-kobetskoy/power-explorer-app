import { SavedEnvironment, SavedQuery, environmentKey, sameEnvironment, sameText } from './saved-query';

/** What the list shows of the saved queries, and what an action on a folder of it touches */

export interface ListFilter {
  /** The environment of the tab. Null when it has none: everything is shown then */
  current: SavedEnvironment | null;
  /** Whether the user asked for all environments */
  all: boolean;
  search: string;
}

export interface FolderGroup {
  key: string;
  /** Null when the list has no folders at all */
  heading: string | null;
  /** The name of the group for a screen reader when the list is grouped by environment too */
  label: string | null;
  queries: SavedQuery[];
}

export interface EnvironmentGroup {
  key: string;
  /** Null while one environment is shown. `address` is empty for the queries of every environment */
  environment: { name: string, address: string } | null;
  folders: FolderGroup[];
}

export interface ListModel {
  /** Whether the list is grouped by environment */
  all: boolean;
  groups: EnvironmentGroup[];
  shown: number;
  /** Queries of other environments that match the search */
  elsewhere: number;
}

export interface FolderScope {
  folder: string;
  /** The queries an action on the folder changes, the ones a search hides included */
  members: SavedQuery[];
  /** Those the action is about */
  environments: (SavedEnvironment | null)[];
  /** How many of the members are shown in every environment, and will change there too */
  everywhere: number;
  /** How many of the members the search hides */
  hidden: number;
  /** Whether a folder of this name stays in another environment */
  elsewhere: boolean;
}

export const ANY_ENVIRONMENT = 'Any environment';
const NO_FOLDER = 'No folder';

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

export function matchesSearch(query: SavedQuery, search: string): boolean {
  const term = search.trim().toLocaleLowerCase();
  return !term || query.name.toLocaleLowerCase().includes(term) || query.folder.toLocaleLowerCase().includes(term);
}

const groupsByEnvironment = ({ current, all }: ListFilter): boolean => all || !current;

const inScope = (query: SavedQuery, filter: ListFilter): boolean =>
  groupsByEnvironment(filter) || !query.environment || sameEnvironment(query.environment, filter.current);

export function listModel(queries: readonly SavedQuery[], filter: ListFilter): ListModel {
  const found = queries.filter(query => matchesSearch(query, filter.search));
  const shown = found.filter(query => inScope(query, filter));
  const all = groupsByEnvironment(filter);
  const headings = shown.some(query => query.folder);

  const groups: EnvironmentGroup[] = all
    ? environmentsOf(shown, filter.current).map(({ key, name, address, queries: own }) =>
      ({ key, environment: { name, address }, folders: foldersOf(own, key, headings, name) }))
    : shown.length ? [{ key: 'current', environment: null, folders: foldersOf(shown, 'current', headings, null) }] : [];

  return { all, groups, shown: shown.length, elsewhere: found.length - shown.length };
}

/** The one of the tab first, the others by name, the queries of every environment last */
function environmentsOf(queries: readonly SavedQuery[], current: SavedEnvironment | null) {
  const byKey = new Map<string, SavedQuery[]>();
  for (const query of queries) {
    const key = environmentKey(query.environment);
    byKey.set(key, [...byKey.get(key) ?? [], query]);
  }
  const currentKey = environmentKey(current);
  const rank = (key: string) => !key ? 2 : key === currentKey ? 0 : 1;

  return [...byKey].map(([key, own]) => {
    const environment = own.reduce((latest, query) => query.modifiedAt > latest.modifiedAt ? query : latest).environment;
    const name = !environment ? ANY_ENVIRONMENT : key === currentKey ? current!.name : environment.name;
    return { key, name, address: environment?.url.replace(/^https:\/\//, '') ?? '', queries: own };
  }).sort((first, second) => rank(first.key) - rank(second.key) || collator.compare(first.name, second.name));
}

function foldersOf(queries: readonly SavedQuery[], scope: string, headings: boolean, environment: string | null): FolderGroup[] {
  const byFolder = new Map<string, SavedQuery[]>();
  for (const query of queries) {
    const key = query.folder.toLocaleLowerCase();
    byFolder.set(key, [...byFolder.get(key) ?? [], query]);
  }
  // The empty name sorts first: the queries without a folder lead
  return [...byFolder].sort(([first], [second]) => collator.compare(first, second)).map(([key, own]) => {
    const folder = own[0].folder;
    return {
      key: `${scope}/${key}`,
      heading: headings ? folder || NO_FOLDER : null,
      label: environment && [environment, folder].filter(Boolean).join(', '),
      queries: [...own].sort((first, second) => collator.compare(first.name, second.name))
    };
  });
}

/** What Rename folder and Delete folder act on, from the row whose menu was opened */
export function folderScope(queries: readonly SavedQuery[], row: SavedQuery, filter: ListFilter): FolderScope {
  const environments = groupsByEnvironment(filter) ? [row.environment] : [filter.current, null];
  const inFolder = queries.filter(query => sameText(query.folder, row.folder));
  const members = inFolder.filter(query => environments.some(environment => sameEnvironment(query.environment, environment)));

  return {
    folder: row.folder,
    members,
    environments,
    everywhere: groupsByEnvironment(filter) ? 0 : members.filter(query => !query.environment).length,
    hidden: members.filter(query => !matchesSearch(query, filter.search)).length,
    elsewhere: inFolder.length > members.length
  };
}

/** `Dec 27`, and with the year when it is not this one */
export function dateLabel(time: number, now = new Date()): string {
  const date = new Date(time);
  return date.toLocaleDateString('en-US', {
    month: 'short', day: 'numeric', ...(date.getFullYear() !== now.getFullYear() && { year: 'numeric' })
  });
}
