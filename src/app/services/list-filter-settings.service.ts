import { Injectable } from '@angular/core';
import { BehaviorSubject, Observable, distinctUntilChanged, map } from 'rxjs';
import { ANY_PROPERTIES, FilterSource, ListFilter, PropertyFilter } from '../components/query-builder/models/list-filter';
import { EnvironmentModel } from '../models/environment-model';
import { parseEnvironmentUrl } from './environment-url';

export const LIST_FILTER_STORAGE_KEY = 'power-explorer.list-filter';

type Filters = Record<string, ListFilter>;

type Environment = Pick<EnvironmentModel, 'apiUrl'>;

const environmentKey = ({ apiUrl }: Environment): string => parseEnvironmentUrl(apiUrl)?.url ?? apiUrl;

/** Owns the list filter of each environment. It is shared by the tabs and kept over a restart. */
@Injectable({ providedIn: 'root' })
export class ListFilterSettingsService {
  private readonly filtersSubject = new BehaviorSubject<Filters>(readStoredFilters());

  /** Undefined while the environment has none. */
  filter$(environment: Environment): Observable<ListFilter | undefined> {
    const key = environmentKey(environment);
    return this.filtersSubject.pipe(map(filters => filters[key]), distinctUntilChanged());
  }

  filterOf(environment: Environment): ListFilter | undefined {
    return this.filtersSubject.value[environmentKey(environment)];
  }

  setFilter(environment: Environment, filter: ListFilter): void {
    // Read again: another window of the extension may have written the filter of another environment
    const filters = { ...this.filtersSubject.value, ...readStoredFilters(), [environmentKey(environment)]: filter };
    try {
      localStorage.setItem(LIST_FILTER_STORAGE_KEY, JSON.stringify(filters));
    } catch {
      // Storage can be unavailable; the choice then only lasts for this session
    }
    this.filtersSubject.next(filters);
  }
}

function readStoredFilters(): Filters {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(LIST_FILTER_STORAGE_KEY) ?? '{}');
    if (!isObject(stored)) return {};
    return Object.fromEntries(Object.entries(stored)
      .filter((entry): entry is [string, Record<string, unknown>] => isObject(entry[1]))
      .map(([key, value]) => [key, toFilter(value)]));
  } catch {
    return {};
  }
}

const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);

/** A value this version does not know counts as not chosen. */
function toFilter(value: Record<string, unknown>): ListFilter {
  return {
    on: value['on'] === true,
    source: toSource(value['source']),
    tables: toProperties(value['tables']),
    columns: toProperties(value['columns'])
  };
}

function toSource(value: unknown): FilterSource | null {
  if (!isObject(value)) return null;
  const { kind, id, name } = value;
  const known = (kind === 'solution' || kind === 'publisher') && typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id);
  return known ? { kind, id, name: typeof name === 'string' ? name : '' } : null;
}

function toProperties(value: unknown): PropertyFilter {
  const stored = isObject(value) ? value : {};
  const oneOf = <T extends string>(name: string, allowed: readonly T[], fallback: T): T =>
    allowed.includes(stored[name] as T) ? stored[name] as T : fallback;
  return {
    type: oneOf('type', ['any', 'custom', 'standard'], ANY_PROPERTIES.type),
    managed: oneOf('managed', ['any', 'yes', 'no'], ANY_PROPERTIES.managed),
    advancedFind: oneOf('advancedFind', ['any', 'yes', 'no'], ANY_PROPERTIES.advancedFind)
  };
}
