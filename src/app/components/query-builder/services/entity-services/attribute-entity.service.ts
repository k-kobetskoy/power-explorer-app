import { Injectable, inject } from '@angular/core';
import { Observable, Subject, map } from 'rxjs';
import { AttributeType } from '../../models/constants/dataverse/attribute-types';
import { API_ENDPOINTS } from 'src/app/config/api-endpoints';
import { AttributeModel } from 'src/app/models/incoming/attrubute/attribute-model';
import { AttributeDefinitionModel } from 'src/app/models/incoming/attrubute/attribute-definition-model';
import { AttributeResponseModel } from 'src/app/models/incoming/attrubute/attribute-response-model';
import { CacheKeys } from 'src/app/config/cache-keys';
import { MetadataLoader } from './abstract/metadata-loader';
import { userLabel } from './abstract/label';
import { toFormColumns, toViewColumns } from './column-sources';

/** The columns of an entity: the ones the lists offer, and all that a query may name. */
export interface EntityColumns {
  offered: AttributeModel[];
  /** Also the companion, File, Image and EntityName columns. A name check reads this list. */
  readable: AttributeModel[];
}

/** The columns of an entity, sorted by what a link-entity can do with them. */
export interface JoinColumns {
  /** Offered in From and To. */
  usable: AttributeModel[];
  /** The entity has them, but this app does not support a join on their type: they are not offered. */
  unsupported: AttributeModel[];
}

const REQUIRED_LEVELS = ['SystemRequired', 'ApplicationRequired'];

const UNSUPPORTED_JOIN_TYPES: string[] = [AttributeType.VIRTUAL, AttributeType.IMAGE];

/** Columns that the lists do not offer: the rest of the `Virtual` columns, and the File, Image and EntityName columns. */
const NOT_OFFERED_TYPES: string[] = [AttributeType.VIRTUAL, AttributeType.FILE, AttributeType.IMAGE, AttributeType.ENTITY_NAME];

/** The `AttributeTypeName` of the columns that Dataverse reports as `Virtual`, and the type this app gives them. */
const VIRTUAL_TYPES: Record<string, string> = {
  MultiSelectPicklistType: AttributeType.MULTI_SELECT_PICKLIST,
  FileType: AttributeType.FILE,
  ImageType: AttributeType.IMAGE
};

@Injectable()
export class AttributeEntityService {
  private readonly loader = inject(MetadataLoader);

  /** Emits when a list that failed to load is worth asking for again. */
  readonly changes$ = this.loader.changes$;

  /** Without an environment the metadata streams are empty, which says nothing about a name being wrong. */
  get hasActiveEnvironment(): boolean {
    return this.loader.hasActiveEnvironment;
  }

  /** `loading` is the spinner of this call, see `MetadataRequest.loading`. */
  getAttributes(entityLogicalName: string, loading?: Subject<boolean>): Observable<AttributeModel[]> {
    return this.getColumns(entityLogicalName, loading).pipe(map(columns => columns.offered));
  }

  /** The same answer of the server, with the columns the lists do not offer. One request serves both methods. */
  getColumns(entityLogicalName: string, loading?: Subject<boolean>): Observable<EntityColumns> {
    return this.loader.load<AttributeResponseModel, EntityColumns>({
      kind: CacheKeys.EntityAttributes,
      parts: [entityLogicalName],
      url: envUrl => API_ENDPOINTS.attributes.getResourceUrl(envUrl, entityLogicalName),
      map: toEntityColumns,
      empty: { offered: [], readable: [] },
      loading
    });
  }

  /** The columns on the active main forms of a table. */
  getFormColumns(entityLogicalName: string): Observable<string[]> {
    return this.loader.load<Parameters<typeof toFormColumns>[0], string[]>({
      kind: CacheKeys.FormColumns,
      parts: [entityLogicalName],
      url: envUrl => API_ENDPOINTS.formColumns.getResourceUrl(envUrl, entityLogicalName),
      map: toFormColumns,
      empty: []
    });
  }

  /** The columns of a table that its active public views show. */
  getViewColumns(entityLogicalName: string): Observable<string[]> {
    return this.loader.load<Parameters<typeof toViewColumns>[0], string[]>({
      kind: CacheKeys.ViewColumns,
      parts: [entityLogicalName],
      url: envUrl => API_ENDPOINTS.viewColumns.getResourceUrl(envUrl, entityLogicalName),
      map: toViewColumns,
      empty: []
    });
  }

  /**
   * Columns that can be used in `from` / `to` of a link-entity. Unlike getAttributes it is not
   * limited by IsValidForForm / IsValidForRead and keeps companion columns.
   */
  getJoinAttributes(entityLogicalName: string, loading?: Subject<boolean>): Observable<AttributeModel[]> {
    return this.getJoinColumns(entityLogicalName, loading).pipe(map(columns => columns.usable));
  }

  /** The same answer of the server, with the columns that a join does not support kept apart. One request serves both methods. */
  getJoinColumns(entityLogicalName: string, loading?: Subject<boolean>): Observable<JoinColumns> {
    return this.loader.load<AttributeResponseModel, JoinColumns>({
      kind: CacheKeys.JoinAttributes,
      parts: [entityLogicalName],
      url: envUrl => API_ENDPOINTS.joinAttributes.getResourceUrl(envUrl, entityLogicalName),
      map: toJoinColumns,
      empty: { usable: [], unsupported: [] },
      loading
    });
  }

  /**
   * The tables the lookup columns of an entity point to. The list of columns does not wait for this request
   * and does not fail with it.
   */
  getLookupTargets(entityLogicalName: string, loading?: Subject<boolean>): Observable<LookupTargets> {
    return this.loader.load<LookupTargetsResponse, LookupTargets>({
      kind: CacheKeys.LookupTargets,
      parts: [entityLogicalName],
      url: envUrl => API_ENDPOINTS.lookupTargets.getResourceUrl(envUrl, entityLogicalName),
      map: toLookupTargets,
      empty: {},
      loading
    });
  }

  /**
   * The columns the hierarchical relationships of an entity point to, in lower case. An entity without a hierarchy gives
   * an empty list: a list is kept by the loader, while a missing answer (`undefined`) is asked for again.
   */
  getHierarchyKeys(entityLogicalName: string, loading?: Subject<boolean>): Observable<HierarchyKeys> {
    return this.loader.load<HierarchyKeysResponse, HierarchyKeys>({
      kind: CacheKeys.HierarchyKeys,
      parts: [entityLogicalName],
      url: envUrl => API_ENDPOINTS.hierarchyKeys.getResourceUrl(envUrl, entityLogicalName),
      map: toHierarchyKeys,
      empty: undefined,
      loading
    });
  }

  /**
   * The format and the behavior of the date columns of an entity, under the logical name of the column in lower case.
   * An entity without a date column gives an empty object: a value is kept by the loader, while a missing answer
   * (`undefined`) is asked for again.
   */
  getDateColumns(entityLogicalName: string, loading?: Subject<boolean>): Observable<DateColumns> {
    return this.loader.load<DateColumnsResponse, DateColumns>({
      kind: CacheKeys.DateColumns,
      parts: [entityLogicalName],
      url: envUrl => API_ENDPOINTS.dateColumns.getResourceUrl(envUrl, entityLogicalName),
      map: toDateColumns,
      empty: undefined,
      loading
    });
  }
}

/** The tables of each lookup column, under the logical name of the column in lower case. */
export type LookupTargets = Record<string, string[]>;

interface LookupTargetsResponse {
  value: { LogicalName: string; Targets?: string[] | null }[];
}

export function toLookupTargets(response: LookupTargetsResponse): LookupTargets {
  return Object.fromEntries((response?.value ?? []).map(column => [column.LogicalName.toLowerCase(), column.Targets ?? []]));
}

/** The columns of an entity that its hierarchical relationships point to; undefined while they are not known. */
export type HierarchyKeys = string[] | undefined;

interface HierarchyKeysResponse {
  value: { ReferencedAttribute?: string | null }[];
}

export function toHierarchyKeys(response: HierarchyKeysResponse): string[] {
  return [...new Set((response?.value ?? []).flatMap(relationship => relationship.ReferencedAttribute ? [relationship.ReferencedAttribute.toLowerCase()] : []))];
}

/** What Dataverse says of a date column: `Format` (`DateOnly` or `DateAndTime`) and `DateTimeBehavior` (`DateOnly`, `UserLocal` or `TimeZoneIndependent`). */
export interface DateColumn {
  format: string | undefined;
  behavior: string | undefined;
}

/** Whether a column holds only a day. Undefined when the answer has no such column. */
export function isDateOnly(column: DateColumn | undefined): boolean | undefined {
  return column && column.behavior === 'DateOnly';
}

/** The date columns of an entity by the logical name in lower case; undefined while they are not known. */
export type DateColumns = Record<string, DateColumn> | undefined;

interface DateColumnsResponse {
  value: { LogicalName: string; Format?: string | null; DateTimeBehavior?: { Value?: string | null } | null }[];
}

export function toDateColumns(response: DateColumnsResponse): Record<string, DateColumn> {
  return Object.fromEntries((response?.value ?? []).map(column => [
    column.LogicalName.toLowerCase(),
    { format: column.Format ?? undefined, behavior: column.DateTimeBehavior?.Value ?? undefined }
  ]));
}

/** A column is usable if it is valid for forms, or readable and not a companion (`AttributeOf` unset). */
export function isQueryableAttribute(a: AttributeDefinitionModel): boolean {
  return a.IsValidForForm === true || (a.IsValidForRead === true && a.AttributeOf == null);
}

export function toQueryableAttributeModels(response: AttributeResponseModel): AttributeModel[] {
  return toAttributeModels({ value: response.value.filter(isQueryableAttribute) })
    .filter(column => !NOT_OFFERED_TYPES.includes(column.attributeType));
}

/** The server already leaves out the columns that cannot be read. */
export function toEntityColumns(response: AttributeResponseModel): EntityColumns {
  return { offered: toQueryableAttributeModels(response), readable: toAttributeModels(response) };
}

export function toJoinColumns(response: AttributeResponseModel): JoinColumns {
  const columns = toAttributeModels(response);
  return {
    usable: columns.filter(column => !UNSUPPORTED_JOIN_TYPES.includes(column.attributeType)),
    unsupported: columns.filter(column => UNSUPPORTED_JOIN_TYPES.includes(column.attributeType))
  };
}

/** The type of a column: a `Virtual` one is told by its `AttributeTypeName`, and stays `Virtual` when that is not one it knows. */
export function typeOfColumn({ AttributeType: attributeType, AttributeTypeName }: Pick<AttributeDefinitionModel, 'AttributeType' | 'AttributeTypeName'>): string {
  return attributeType === AttributeType.VIRTUAL ? VIRTUAL_TYPES[AttributeTypeName?.Value ?? ''] ?? attributeType : attributeType;
}

function toAttributeModels({ value }: AttributeResponseModel): AttributeModel[] {
  return value.map((column): AttributeModel => {
    const { LogicalName: logicalName, SchemaName: schemaName, DisplayName } = column;
    const required = REQUIRED_LEVELS.includes(column.RequiredLevel?.Value ?? '');
    return {
      logicalName, displayName: userLabel(DisplayName), attributeType: typeOfColumn(column),
      ...(schemaName && { schemaName }), ...(required && { required }), ...(column.AttributeOf && { attributeOf: column.AttributeOf })
    };
  });
}
