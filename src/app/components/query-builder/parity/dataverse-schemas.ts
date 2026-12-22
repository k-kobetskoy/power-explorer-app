/** The made-up tables the fake Dataverse answers with. */

export interface FakeColumn {
  logicalName: string;
  attributeType: string;
  /** Tells the kinds of `Virtual` columns apart. */
  typeName?: string;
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
    column('donotemail', 'Boolean'),
    column('industrycode', 'Picklist'),
    column('statecode', 'State'),
    column('statuscode', 'Status'),
    column('tags', 'Virtual', 'MultiSelectPicklistType'),
    column('entityimage', 'Virtual', 'ImageType'),
    column('createdon', 'DateTime'),
    column('primarycontactid', 'Lookup'),
    column('parentaccountid', 'Lookup'),
    column('ownerid', 'Owner'),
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
    column('parentcustomerid', 'Customer'),
    column('createdon', 'DateTime'),
    column('ownerid', 'Owner'),
  ],
};

/** A table whose list of columns comes back empty. */
const emptytable: FakeTable = { logicalName: 'emptytable', entitySetName: 'emptytables', primaryId: 'emptytableid', hierarchyKeys: [], columns: [] };

export const MAIN_SCHEMA: FakeTable[] = [account, contact, emptytable];

/** Another environment: no contact table, and `account` has other columns. */
export const OTHER_SCHEMA: FakeTable[] = [
  {
    ...account,
    columns: [column('accountid', 'Uniqueidentifier'), column('name', 'String'), column('legacycode', 'String')],
  },
];
