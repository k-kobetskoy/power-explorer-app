import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { API_ENDPOINTS } from 'src/app/config/api-endpoints';
import { CacheKeys } from 'src/app/config/cache-keys';
import {
  ColumnProperties, ComponentRow, FilterSource, SolutionContent, TableProperties, toSolutionContent
} from '../../models/list-filter';
import { MetadataLoader } from './abstract/metadata-loader';

export interface Publisher {
  id: string;
  name: string;
  uniqueName: string;
}

export interface Solution {
  id: string;
  name: string;
  uniqueName: string;
  managed: boolean;
  publisher: Publisher | null;
}

interface SolutionsResponse {
  value: {
    solutionid: string;
    uniquename: string;
    friendlyname?: string | null;
    ismanaged: boolean;
    publisherid?: { publisherid: string; uniquename: string; friendlyname?: string | null } | null;
  }[];
}

interface PropertiesRow {
  LogicalName: string;
  MetadataId: string;
  IsManaged: boolean;
}

interface TablePropertiesResponse {
  value: (PropertiesRow & { IsCustomEntity: boolean; IsValidForAdvancedFind: boolean })[];
}

interface ColumnPropertiesResponse {
  value: (PropertiesRow & {
    IsCustomAttribute: boolean;
    IsValidForAdvancedFind?: { Value: boolean } | null;
    IsPrimaryId?: boolean | null;
    IsPrimaryName?: boolean | null;
  })[];
}

/** What the filter of the lists needs from the environment. Nothing here is asked for while the filter is off. */
@Injectable()
export class SolutionEntityService {
  private readonly loader = inject(MetadataLoader);

  /** Emits when a list that failed to load is worth asking for again. */
  readonly changes$ = this.loader.changes$;

  /** The visible solutions of the environment. */
  getSolutions(): Observable<Solution[]> {
    return this.loader.load<SolutionsResponse, Solution[]>({
      kind: CacheKeys.Solutions,
      url: envUrl => API_ENDPOINTS.solutions.getResourceUrl(envUrl),
      map: toSolutions,
      allPages: true,
      empty: []
    });
  }

  getContent({ kind, id }: Pick<FilterSource, 'kind' | 'id'>): Observable<SolutionContent> {
    return this.loader.load<{ value: ComponentRow[] }, SolutionContent>({
      kind: CacheKeys.SolutionContent,
      parts: [kind, id],
      url: envUrl => API_ENDPOINTS.solutionContent.getResourceUrl(envUrl, kind, id),
      map: ({ value }) => toSolutionContent(value),
      allPages: true,
      empty: toSolutionContent([])
    });
  }

  getTableProperties(): Observable<TableProperties[]> {
    return this.loader.load<TablePropertiesResponse, TableProperties[]>({
      kind: CacheKeys.TableProperties,
      url: envUrl => API_ENDPOINTS.tableProperties.getResourceUrl(envUrl),
      map: toTableProperties,
      empty: []
    });
  }

  getColumnProperties(entityLogicalName: string): Observable<ColumnProperties[]> {
    return this.loader.load<ColumnPropertiesResponse, ColumnProperties[]>({
      kind: CacheKeys.ColumnProperties,
      parts: [entityLogicalName],
      url: envUrl => API_ENDPOINTS.columnProperties.getResourceUrl(envUrl, entityLogicalName),
      map: toColumnProperties,
      empty: []
    });
  }
}

export function toSolutions({ value }: SolutionsResponse): Solution[] {
  return value.map(row => ({
    id: row.solutionid,
    name: row.friendlyname || row.uniquename,
    uniqueName: row.uniquename,
    managed: !!row.ismanaged,
    publisher: row.publisherid ? {
      id: row.publisherid.publisherid,
      name: row.publisherid.friendlyname || row.publisherid.uniquename,
      uniqueName: row.publisherid.uniquename
    } : null
  }));
}

export function toTableProperties({ value }: TablePropertiesResponse): TableProperties[] {
  return value.map(row => ({
    logicalName: row.LogicalName,
    metadataId: row.MetadataId,
    custom: !!row.IsCustomEntity,
    managed: !!row.IsManaged,
    advancedFind: !!row.IsValidForAdvancedFind
  }));
}

export function toColumnProperties({ value }: ColumnPropertiesResponse): ColumnProperties[] {
  return value.map(row => ({
    logicalName: row.LogicalName,
    metadataId: row.MetadataId,
    custom: !!row.IsCustomAttribute,
    managed: !!row.IsManaged,
    advancedFind: !!row.IsValidForAdvancedFind?.Value,
    alwaysShown: !!row.IsPrimaryId || !!row.IsPrimaryName
  }));
}
