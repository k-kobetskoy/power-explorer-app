import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { API_ENDPOINTS } from 'src/app/config/api-endpoints';
import { CacheKeys } from 'src/app/config/cache-keys';
import { DisplayNameModel } from 'src/app/models/incoming/environment/display-name-model';
import { userLabel } from './abstract/label';
import { MetadataLoader } from './abstract/metadata-loader';
import { typeOfColumn } from './attribute-entity.service';

/** What Dataverse says of one table. A property it does not send is '' or undefined. */
export interface TableDetails {
  logicalName: string;
  schemaName: string;
  entitySetName: string;
  displayName: string;
  pluralName: string;
  description: string;
  primaryIdAttribute: string;
  primaryNameAttribute: string;
  ownershipType: string;
  isCustom: boolean | undefined;
  isManaged: boolean | undefined;
}

/** What Dataverse says of one column. The properties of its type are undefined for the other types. */
export interface ColumnDetails {
  logicalName: string;
  schemaName: string;
  displayName: string;
  description: string;
  /** As in the column lists: a `Virtual` column is told by its `AttributeTypeName`. */
  attributeType: string;
  /** `AttributeTypeName` without `Type` at its end */
  typeName: string;
  requiredLevel: string;
  format: string | undefined;
  maxLength: number | undefined;
  minValue: number | undefined;
  maxValue: number | undefined;
  precision: number | undefined;
  dateTimeBehavior: string | undefined;
  targets: string[];
}

interface TableResponse {
  LogicalName: string;
  SchemaName?: string | null;
  EntitySetName?: string | null;
  DisplayName?: DisplayNameModel | null;
  DisplayCollectionName?: DisplayNameModel | null;
  Description?: DisplayNameModel | null;
  PrimaryIdAttribute?: string | null;
  PrimaryNameAttribute?: string | null;
  OwnershipType?: string | null;
  IsCustomEntity?: boolean | null;
  IsManaged?: boolean | null;
}

interface ColumnResponse {
  LogicalName: string;
  SchemaName?: string | null;
  DisplayName?: DisplayNameModel | null;
  Description?: DisplayNameModel | null;
  AttributeType: string;
  AttributeTypeName?: { Value?: string | null } | null;
  RequiredLevel?: { Value?: string | null } | null;
  Format?: string | null;
  FormatName?: { Value?: string | null } | null;
  MaxLength?: number | null;
  MinValue?: number | null;
  MaxValue?: number | null;
  Precision?: number | null;
  DateTimeBehavior?: { Value?: string | null } | null;
  Targets?: string[] | null;
}

/** One table and one column with all their properties. The lists of tables and columns do not ask for these. */
@Injectable()
export class MetadataDetailsService {
  private readonly loader = inject(MetadataLoader);

  /** Emits when an answer that failed to load is worth asking for again. */
  readonly changes$ = this.loader.changes$;

  getTable(entityLogicalName: string): Observable<TableDetails | null> {
    return this.loader.load<TableResponse, TableDetails | null>({
      kind: CacheKeys.TableDetails,
      parts: [entityLogicalName],
      url: envUrl => API_ENDPOINTS.tableDetails.getResourceUrl(envUrl, entityLogicalName),
      map: toTableDetails,
      empty: null
    });
  }

  getColumn(entityLogicalName: string, attributeName: string): Observable<ColumnDetails | null> {
    return this.loader.load<ColumnResponse, ColumnDetails | null>({
      kind: CacheKeys.ColumnDetails,
      parts: [entityLogicalName, attributeName],
      url: envUrl => API_ENDPOINTS.columnDetails.getResourceUrl(envUrl, entityLogicalName, attributeName),
      map: toColumnDetails,
      empty: null
    });
  }
}

export function toTableDetails(table: TableResponse): TableDetails {
  return {
    logicalName: table.LogicalName,
    schemaName: table.SchemaName ?? '',
    entitySetName: table.EntitySetName ?? '',
    displayName: userLabel(table.DisplayName),
    pluralName: userLabel(table.DisplayCollectionName),
    description: userLabel(table.Description),
    primaryIdAttribute: table.PrimaryIdAttribute ?? '',
    primaryNameAttribute: table.PrimaryNameAttribute ?? '',
    ownershipType: table.OwnershipType ?? '',
    isCustom: table.IsCustomEntity ?? undefined,
    isManaged: table.IsManaged ?? undefined
  };
}

export function toColumnDetails(column: ColumnResponse): ColumnDetails {
  return {
    logicalName: column.LogicalName,
    schemaName: column.SchemaName ?? '',
    displayName: userLabel(column.DisplayName),
    description: userLabel(column.Description),
    attributeType: typeOfColumn(column),
    typeName: (column.AttributeTypeName?.Value ?? column.AttributeType).replace(/Type$/, ''),
    requiredLevel: column.RequiredLevel?.Value ?? '',
    format: column.FormatName?.Value ?? column.Format ?? undefined,
    maxLength: column.MaxLength ?? undefined,
    minValue: column.MinValue ?? undefined,
    maxValue: column.MaxValue ?? undefined,
    precision: column.Precision ?? undefined,
    dateTimeBehavior: column.DateTimeBehavior?.Value ?? undefined,
    targets: column.Targets ?? []
  };
}
