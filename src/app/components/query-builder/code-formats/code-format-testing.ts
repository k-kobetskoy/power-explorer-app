/** Trees and made-up metadata for the specs of the code formats. */
import { Lookup, Metadata } from '../core/metadata';
import { IdSource, ModelNode } from '../core/model-node';
import { parse } from '../core/parse';
import { AttributeType } from '../models/constants/dataverse/attribute-types';
import { AttributeModel } from '../../../models/incoming/attrubute/attribute-model';
import { EntityModel } from '../../../models/incoming/environment/entity-model';
import { LinkEntityResponseModel } from '../../../models/incoming/link/link-entity-response-model';
import { CodeContext, CodeResult } from './code-format';

export function treeOf(xml: string): ModelNode {
  let last = 0;
  const newId: IdSource = () => `n${++last}`;
  const parsed = parse(xml, { newId, unknownAttributes: 'warning' });
  if ('errors' in parsed) {
    throw new Error(parsed.errors.map(error => error.message).join(' '));
  }
  return parsed.tree;
}

/** The columns of every table of the specs: one of each type whose values are written differently. */
export const COLUMNS: readonly AttributeModel[] = Object.entries({
  name: AttributeType.STRING,
  description: AttributeType.MEMO,
  accountid: AttributeType.UNIQUE_IDENTIFIER,
  ownerid: AttributeType.OWNER,
  parentaccountid: AttributeType.LOOKUP,
  customerid: AttributeType.CUSTOMER,
  statecode: AttributeType.STATE,
  statuscode: AttributeType.STATUS,
  industrycode: AttributeType.PICKLIST,
  interests: AttributeType.MULTI_SELECT_PICKLIST,
  donotemail: AttributeType.BOOLEAN,
  numberofemployees: AttributeType.INTEGER,
  revenue: AttributeType.MONEY,
  rate: AttributeType.DECIMAL,
  latitude: AttributeType.DOUBLE,
  versionnumber: AttributeType.BIG_INT,
  createdon: AttributeType.DATE_TIME
}).map(([logicalName, attributeType]) => ({ logicalName, attributeType, displayName: logicalName }));

const ENTITIES: readonly EntityModel[] = ['account', 'contact'].map(logicalName =>
  ({ logicalName, displayName: logicalName, entitySetName: `${logicalName}s`, primaryIdAttribute: `${logicalName}id` }));

const loaded = <T>(data: T): Lookup<T> => ({ state: 'loaded', data });

export const METADATA: Metadata = {
  entities: () => loaded(ENTITIES),
  columns: () => loaded(COLUMNS),
  joinColumns: () => loaded({ usable: COLUMNS, unsupported: [] }),
  hierarchyKeys: () => loaded(['accountid']),
  relationships: logicalName => loaded(relationshipsOf(logicalName)),
  dateColumns: () => loaded({ createdon: { behavior: 'UserLocal' } }),
  // India Standard Time: no daylight time
  userTimeZone: () => loaded([
    { effectiveFrom: 0, bias: -330, standardBias: 0, daylightBias: -60, toDaylight: null, toStandard: null }
  ])
};

function relationshipsOf(logicalName: string): LinkEntityResponseModel {
  return { LogicalName: logicalName, ManyToOneRelationships: [], OneToManyRelationships: [], ManyToManyRelationships: [] };
}

export const CONTEXT: CodeContext = { metadata: METADATA, environmentUrl: 'https://org.example.com/', dateZone: 'utc' };

export function codeText(result: CodeResult): string {
  if (result.kind !== 'code') {
    throw new Error(`Expected code: ${JSON.stringify(result)}`);
  }
  return result.parts.map(part => part.text).join('\n\n');
}

export function reasonsOf(result: CodeResult): string[] {
  if (result.kind !== 'reasons') {
    throw new Error(`Expected reasons: ${JSON.stringify(result)}`);
  }
  return result.reasons.map(reason => reason.message);
}
