/** The made-up tables the fake Dataverse answers with. */

export interface FakeColumn {
  logicalName: string;
  attributeType: string;
  /** Tells the kinds of `Virtual` columns apart. */
  typeName?: string;
  /** Code and label of the choices of a picklist, state, status or Boolean column. A Boolean lists true first. */
  options?: [number, string][];
  /** The tables a lookup column points to. */
  targets?: string[];
  /** The column this one is a companion of. A companion is readable but not valid for forms. */
  attributeOf?: string;
}

/** An N:1 relationship of the table that holds the lookup column. */
export interface FakeLookup {
  schemaName: string;
  table: string;
  column: string;
  target: string;
  targetColumn: string;
}

export interface FakeManyToMany {
  schemaName: string;
  intersect: string;
  tables: [string, string];
  columns: [string, string];
}

export interface FakeTable {
  logicalName: string;
  entitySetName: string;
  primaryId: string;
  columns: FakeColumn[];
  /** The columns that hierarchical relationships point to. */
  hierarchyKeys: string[];
}

const column = (logicalName: string, attributeType: string, typeName?: string): FakeColumn => ({ logicalName, attributeType, typeName });
const choice = (logicalName: string, attributeType: string, options: [number, string][], typeName?: string): FakeColumn =>
  ({ logicalName, attributeType, typeName, options });
const lookup = (logicalName: string, attributeType: string, ...targets: string[]): FakeColumn => ({ logicalName, attributeType, targets });

const account: FakeTable = {
  logicalName: 'account',
  entitySetName: 'accounts',
  primaryId: 'accountid',
  hierarchyKeys: ['accountid'],
  columns: [
    column('accountid', 'Uniqueidentifier'),
    column('name', 'String'),
    column('description', 'Memo'),
    column('numberofemployees', 'Integer'),
    column('versionnumber', 'BigInt'),
    column('revenue', 'Money'),
    column('exchangerate', 'Decimal'),
    column('address1_latitude', 'Double'),
    choice('donotemail', 'Boolean', [[1, 'Do not allow'], [0, 'Allow']]),
    choice('industrycode', 'Picklist', [[1, 'Accounting'], [2, 'Agriculture'], [3, 'Broadcasting']]),
    choice('statecode', 'State', [[0, 'Active'], [1, 'Inactive']]),
    choice('statuscode', 'Status', [[1, 'Active'], [2, 'Inactive']]),
    choice('tags', 'Virtual', [[1, 'Red'], [2, 'Green']], 'MultiSelectPicklistType'),
    { logicalName: 'tagsname', attributeType: 'Virtual', typeName: 'VirtualType', attributeOf: 'tags' },
    column('entityimage', 'Virtual', 'ImageType'),
    column('createdon', 'DateTime'),
    lookup('primarycontactid', 'Lookup', 'contact'),
    lookup('parentaccountid', 'Lookup', 'account'),
    lookup('ownerid', 'Owner', 'systemuser', 'team'),
  ],
};

const contact: FakeTable = {
  logicalName: 'contact',
  entitySetName: 'contacts',
  primaryId: 'contactid',
  hierarchyKeys: [],
  columns: [
    column('contactid', 'Uniqueidentifier'),
    column('fullname', 'String'),
    column('emailaddress1', 'String'),
    column('creditlimit', 'Money'),
    lookup('parentcustomerid', 'Customer', 'account', 'contact'),
    column('createdon', 'DateTime'),
    lookup('ownerid', 'Owner', 'systemuser', 'team'),
  ],
};

/** A table whose list of columns comes back empty. */
const emptytable: FakeTable = { logicalName: 'emptytable', entitySetName: 'emptytables', primaryId: 'emptytableid', hierarchyKeys: [], columns: [] };

const table = (logicalName: string, ...columns: string[]): FakeTable => ({
  logicalName,
  entitySetName: `${logicalName}s`,
  primaryId: `${logicalName}id`,
  hierarchyKeys: [],
  columns: [column(`${logicalName}id`, 'Uniqueidentifier'), ...columns.map(name => column(name, name.endsWith('id') ? 'Uniqueidentifier' : 'String'))],
});

const manyToManyTables = [
  table('lead', 'fullname'),
  table('campaign', 'name'),
  table('accountlead', 'accountid', 'leadid'),
  table('accountcampaign', 'accountid', 'campaignid'),
];

export const MAIN_SCHEMA: FakeTable[] = [account, contact, emptytable, ...manyToManyTables];

export const LOOKUPS: FakeLookup[] = [
  { schemaName: 'account_primary_contact', table: 'account', column: 'primarycontactid', target: 'contact', targetColumn: 'contactid' },
  { schemaName: 'contact_customer_accounts', table: 'contact', column: 'parentcustomerid', target: 'account', targetColumn: 'accountid' },
];

export const MANY_TO_MANY: FakeManyToMany[] = [
  { schemaName: 'accountleads', intersect: 'accountlead', tables: ['account', 'lead'], columns: ['accountid', 'leadid'] },
  { schemaName: 'accountcampaigns', intersect: 'accountcampaign', tables: ['account', 'campaign'], columns: ['accountid', 'campaignid'] },
];

/** Another environment: no contact table, and `account` has other columns. */
export const OTHER_SCHEMA: FakeTable[] = [
  {
    ...account,
    columns: [column('accountid', 'Uniqueidentifier'), column('name', 'String'), column('legacycode', 'String')],
  },
];
