import { parseEnvironmentUrl } from 'src/app/services/environment-url';
import { inEditorForm } from '../services/unparsed-edits.service';
import {
  MAX_NAME_LENGTH, SavedEnvironment, SavedQuery, findNameHolder, folderSpelling, freeName
} from './saved-query';

/** The export file and what an import does with it */

const FORMAT = 'power-explorer-saved-queries';
const VERSION = 1;

export type ImportedQuery = Omit<SavedQuery, 'id' | 'revision'>;

/** What to do with a query whose name another one has, with another text */
export type ConflictChoice = 'skip' | 'replace' | 'keep';

export interface ImportPlan {
  /** New records and replaced ones */
  writes: SavedQuery[];
  /** How many queries of the file are saved already */
  same: number;
  /** The queries of the file whose name is taken by another text */
  conflicts: ImportedQuery[];
}

export type ExportRead =
  | { kind: 'queries', queries: ImportedQuery[] }
  | { kind: 'not-export' }
  | { kind: 'newer' };

export function exportFileName(date: Date): string {
  const two = (value: number) => String(value).padStart(2, '0');
  return `power-explorer-queries-${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}.json`;
}

export function exportText(queries: readonly SavedQuery[]): string {
  const exported = queries.map(({ name, folder, xml, environment, modifiedAt }) => ({ name, folder, xml, environment, modifiedAt }));
  return JSON.stringify({ format: FORMAT, version: VERSION, queries: exported }, null, 2);
}

function parseJson(text: string): { format?: unknown, version?: unknown, queries?: unknown } | null {
  try {
    const value = JSON.parse(text);
    return value && typeof value === 'object' ? value : null;
  } catch {
    // Never logged: the message of the error quotes the text
    return null;
  }
}

export function isExportText(text: string): boolean {
  return parseJson(text)?.format === FORMAT;
}

/** The file is somebody else's data: a query that is not right makes the whole file unreadable */
export function readExportText(text: string, now = Date.now()): ExportRead {
  const file = parseJson(text);
  if (file?.format !== FORMAT || typeof file.version !== 'number') return { kind: 'not-export' };
  if (file.version > VERSION) return { kind: 'newer' };
  if (file.version !== VERSION || !Array.isArray(file.queries)) return { kind: 'not-export' };

  const queries: ImportedQuery[] = [];
  for (const entry of file.queries) {
    const query = toImported(entry, now);
    if (!query) return { kind: 'not-export' };
    queries.push(query);
  }
  return { kind: 'queries', queries };
}

function toImported(entry: unknown, now: number): ImportedQuery | null {
  const { name, folder = '', xml, environment = null, modifiedAt } = (entry ?? {}) as Record<string, unknown>;
  if (typeof name !== 'string' || typeof folder !== 'string' || typeof xml !== 'string') return null;

  const trimmedName = name.trim();
  const trimmedFolder = folder.trim();
  if (!trimmedName || trimmedName.length > MAX_NAME_LENGTH || trimmedFolder.length > MAX_NAME_LENGTH || !xml.trim()) return null;

  const known = toEnvironment(environment);
  if (known === undefined) return null;

  const time = typeof modifiedAt === 'number' && !Number.isNaN(new Date(modifiedAt).getTime()) ? modifiedAt : now;
  return { name: trimmedName, folder: trimmedFolder, xml, environment: known, modifiedAt: time };
}

/** Undefined when the fields have other types. An address that is not a Dataverse one makes the query one of every environment */
function toEnvironment(value: unknown): SavedEnvironment | null | undefined {
  if (value === null) return null;
  const { url, name } = (value ?? {}) as Record<string, unknown>;
  if (typeof url !== 'string' || typeof name !== 'string') return undefined;

  // Only for the filter and for the screen: nothing connects to it
  const parsed = parseEnvironmentUrl(url);
  return parsed && { url: parsed.url, name: name.trim().slice(0, 200) || parsed.urlName };
}

export function planImport(
  existing: readonly SavedQuery[], incoming: readonly ImportedQuery[], choice: ConflictChoice, newId: () => string
): ImportPlan {
  const all = [...existing];
  const writes = new Map<string, SavedQuery>();
  const conflicts: ImportedQuery[] = [];
  let same = 0;

  const write = (query: SavedQuery) => {
    const index = all.findIndex(other => other.id === query.id);
    all.splice(index < 0 ? all.length : index, 1, query);
    writes.set(query.id, query);
  };
  const add = (query: ImportedQuery) =>
    write({ ...query, folder: folderSpelling(all, query.environment, query.folder), id: newId(), revision: 1 });
  const textOf = (query: ImportedQuery) => inEditorForm(query.xml);

  for (const query of incoming) {
    const holder = findNameHolder(all, query);
    if (!holder) {
      add(query);
    } else if (textOf(holder) === textOf(query)) {
      same++;
    } else {
      conflicts.push(query);
      if (choice === 'keep') {
        add({ ...query, name: freeName(all, query) });
      } else if (choice === 'replace') {
        write({ ...holder, xml: query.xml, modifiedAt: query.modifiedAt, revision: holder.revision + 1 });
      }
    }
  }
  return { writes: [...writes.values()], same, conflicts };
}
