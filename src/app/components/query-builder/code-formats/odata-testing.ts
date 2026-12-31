/** Made-up tables and relationships for the specs of the OData formats. */
import { LinkEntityResponseModel, RelationshipModel, RelationshipType } from '../../../models/incoming/link/link-entity-response-model';
import { EntityModel } from '../../../models/incoming/environment/entity-model';
import { Lookup, Metadata } from '../core/metadata';
import { CodeContext } from './code-format';
import { COLUMNS, METADATA } from './code-format-testing';

const loaded = <T>(data: T): Lookup<T> => ({ state: 'loaded', data });

const ENTITIES: readonly EntityModel[] = [
  ['account', 'accounts'], ['contact', 'contacts'], ['lead', 'leads'], ['systemuser', 'systemusers']
].map(([logicalName, entitySetName]) =>
  ({ logicalName, displayName: logicalName, entitySetName, primaryIdAttribute: `${logicalName}id` }));

/** A lookup column of `from` and the two navigation properties of its relationship. */
const relationship = (
  from: string, column: string, to: string, lookupProperty: string, collection: string
): RelationshipModel => ({
  SchemaName: collection,
  ReferencingEntityName: from, ReferencingAttribute: column, ReferencingEntityNavigationPropertyName: lookupProperty,
  ReferencedEntityName: to, ReferencedAttribute: `${to}id`, ReferencedEntityNavigationPropertyName: collection,
  RelationshipType: RelationshipType.ManyToOne
});

const PRIMARY_CONTACT = relationship('account', 'primarycontactid', 'contact', 'primarycontactid', 'account_primary_contact');
const CUSTOMER = relationship('contact', 'parentaccountid', 'account', 'parentaccountid', 'contact_customer_accounts');
const OWNER = relationship('account', 'ownerid', 'systemuser', 'owninguser', 'user_accounts');
const CONTACT_OWNER = relationship('contact', 'ownerid', 'systemuser', 'owninguser', 'user_contacts');

/** A lookup that leads to two tables. */
const CUSTOMER_ACCOUNT = relationship('account', 'customerid', 'account', 'customerid_account', 'account_customer_accounts');
const CUSTOMER_CONTACT = relationship('account', 'customerid', 'contact', 'customerid_contact', 'contact_account_customers');

const ALL = [PRIMARY_CONTACT, CUSTOMER, OWNER, CONTACT_OWNER, CUSTOMER_ACCOUNT, CUSTOMER_CONTACT];

const relationshipsOf = (table: string): LinkEntityResponseModel => ({
  LogicalName: table,
  ManyToOneRelationships: ALL.filter(one => one.ReferencingEntityName === table),
  OneToManyRelationships: ALL.filter(one => one.ReferencedEntityName === table),
  ManyToManyRelationships: table === 'account' || table === 'lead' ? [{
    SchemaName: 'accountleads_association', IntersectEntityName: 'accountleads',
    Entity1LogicalName: 'account', Entity1IntersectAttribute: 'accountid',
    Entity1NavigationPropertyName: 'accountleads_leads',
    Entity2LogicalName: 'lead', Entity2IntersectAttribute: 'leadid',
    Entity2NavigationPropertyName: 'accountleads_accounts'
  }] : []
});

export const ODATA_METADATA: Metadata = {
  ...METADATA,
  entities: () => loaded(ENTITIES),
  columns: () => loaded([
    ...COLUMNS,
    { logicalName: 'primarycontactid', attributeType: 'Lookup', displayName: '' },
    { logicalName: 'closedon', attributeType: 'DateTime', displayName: '' },
    { logicalName: 'owneridname', attributeType: 'String', displayName: '', attributeOf: 'ownerid' }
  ]),
  relationships: table => loaded(relationshipsOf(table)),
  dateColumns: () => loaded({
    createdon: { behavior: 'UserLocal' }, closedon: { behavior: 'DateOnly' }
  })
};

export const ODATA_CONTEXT: CodeContext = { metadata: ODATA_METADATA, environmentUrl: 'https://org.example.com/', dateZone: 'utc' };

export const fetchOf = (body: string, attributes = ''): string =>
  `<fetch${attributes}><entity name="account">${body}</entity></fetch>`;
