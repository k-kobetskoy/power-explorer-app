import { LinkEntityResponseModel, RelationshipType } from 'src/app/models/incoming/link/link-entity-response-model';
import { AttributeType } from '../models/constants/dataverse/attribute-types';
import { ColumnDetails, TableDetails, toColumnDetails } from '../services/entity-services/metadata-details.service';
import { PanelRow, PanelSection, columnRows, choiceRows, relationRows, search, tableRows } from './metadata-rows';

const columnOf = (attributeType: string, rest: Partial<ColumnDetails> = {}): ColumnDetails => ({
  logicalName: 'col', schemaName: 'Col', displayName: 'Col', description: '', attributeType, typeName: attributeType,
  requiredLevel: 'None', format: undefined, maxLength: undefined, minValue: undefined, maxValue: undefined, precision: undefined,
  dateTimeBehavior: undefined, targets: [], ...rest
});

const lines = (rows: PanelRow[]): string[] => rows.map(row => `${row.label}: ${row.cells[0].text}`);
const typeLines = (column: ColumnDetails): string[] => lines(columnRows(column)).slice(3);

describe('columnRows', () => {
  it('leaves out empty properties', () => {
    expect(lines(columnRows(columnOf(AttributeType.UNIQUE_IDENTIFIER, { displayName: '' })))).toEqual([
      'Logical name: col', 'Schema name: Col', 'Type: Unique identifier', 'Required: Optional'
    ]);
  });

  it.each([
    ['None', 'Optional'],
    ['Recommended', 'Business recommended'],
    ['ApplicationRequired', 'Business required'],
    ['SystemRequired', 'System required']
  ])('names the requirement level %s', (requiredLevel, name) => {
    expect(lines(columnRows(columnOf(AttributeType.STRING, { requiredLevel })))).toContain(`Required: ${name}`);
  });

  it('shows format and length of texts', () => {
    expect(typeLines(columnOf(AttributeType.STRING, { format: 'Email', maxLength: 100 })))
      .toEqual(['Type: Text', 'Required: Optional', 'Format: Email', 'Max length: 100']);
    expect(typeLines(columnOf(AttributeType.MEMO, { format: 'TextArea', maxLength: 2000 })))
      .toEqual(['Type: Multiline text', 'Required: Optional', 'Format: TextArea', 'Max length: 2,000']);
  });

  it('shows the range of whole numbers and leaves out the format None', () => {
    expect(typeLines(columnOf(AttributeType.INTEGER, { format: 'None', minValue: 0, maxValue: 1000000000 })))
      .toEqual(['Type: Whole number', 'Required: Optional', 'Minimum: 0', 'Maximum: 1,000,000,000']);
    expect(typeLines(columnOf(AttributeType.INTEGER, { format: 'Duration', minValue: 0, maxValue: 10 })))
      .toContain('Format: Duration');
  });

  it('writes the ends of a big integer exactly, though the answer rounds them', () => {
    const rows = columnRows(columnOf(AttributeType.BIG_INT, { minValue: -9223372036854776000, maxValue: 9223372036854776000 }));
    const maximum = rows.find(row => row.label === 'Maximum')!.cells[0];

    expect(maximum).toEqual({ name: 'Maximum', text: '9,223,372,036,854,775,807', copy: '9223372036854775807' });
    expect(rows.find(row => row.label === 'Minimum')!.cells[0].copy).toBe('-9223372036854775808');
  });

  it('shows range and precision of the numbers with decimals', () => {
    expect(typeLines(columnOf(AttributeType.MONEY, { minValue: 0, maxValue: 100000000000000, precision: 2 })))
      .toEqual(['Type: Currency', 'Required: Optional', 'Minimum: 0', 'Maximum: 100,000,000,000,000', 'Precision: 2']);
    expect(typeLines(columnOf(AttributeType.DECIMAL, { minValue: 1e-12, maxValue: 1, precision: 12 })))
      .toContain('Minimum: 0.000000000001');
    expect(typeLines(columnOf(AttributeType.DOUBLE, { minValue: -90, maxValue: 90, precision: 5 }))).toContain('Type: Float');
  });

  it('shows format and behavior of a date', () => {
    expect(typeLines(columnOf(AttributeType.DATE_TIME, { format: 'DateOnly', dateTimeBehavior: 'TimeZoneIndependent' })))
      .toEqual(['Type: Date and time', 'Required: Optional', 'Format: DateOnly', 'Behavior: TimeZoneIndependent']);
  });

  it.each([
    [AttributeType.PICKLIST, 'Choice'],
    [AttributeType.MULTI_SELECT_PICKLIST, 'Choices'],
    [AttributeType.STATE, 'Status'],
    [AttributeType.STATUS, 'Status reason'],
    [AttributeType.BOOLEAN, 'Yes/No'],
    [AttributeType.LOOKUP, 'Lookup'],
    [AttributeType.CUSTOMER, 'Customer'],
    [AttributeType.OWNER, 'Owner'],
    [AttributeType.PARTY_LIST, 'Activity party']
  ])('names the type %s and adds no rows to it', (attributeType, name) => {
    expect(typeLines(columnOf(attributeType))).toEqual([`Type: ${name}`, 'Required: Optional']);
  });

  it('names another type by its AttributeTypeName without Type', () => {
    const details = toColumnDetails({ LogicalName: 'logo', AttributeType: 'Virtual', AttributeTypeName: { Value: 'ImageType' } });

    expect(lines(columnRows(details))).toContain('Type: Image');
  });

  it('reads a virtual column of several choices as Choices', () => {
    const details = toColumnDetails({ LogicalName: 'tags', AttributeType: 'Virtual', AttributeTypeName: { Value: 'MultiSelectPicklistType' } });

    expect(details.attributeType).toBe(AttributeType.MULTI_SELECT_PICKLIST);
    expect(lines(columnRows(details))).toContain('Type: Choices');
  });
});

describe('tableRows', () => {
  const table: TableDetails = {
    logicalName: 'account', schemaName: 'Account', entitySetName: 'accounts', displayName: 'Account', pluralName: 'Accounts',
    description: 'A business.', primaryIdAttribute: 'accountid', primaryNameAttribute: 'name', ownershipType: 'UserOwned',
    isCustom: false, isManaged: true
  };

  it('lists the properties of a table in order', () => {
    expect(lines(tableRows(table))).toEqual([
      'Display name: Account', 'Plural name: Accounts', 'Logical name: account', 'Schema name: Account', 'Set name: accounts',
      'Description: A business.', 'Primary key: accountid', 'Name column: name', 'Ownership: User or team', 'Origin: Standard',
      'Managed: Yes'
    ]);
  });

  it.each([['OrganizationOwned', 'Organization'], ['None', 'None'], ['BusinessOwned', 'BusinessOwned']])(
    'names the ownership %s', (ownershipType, name) => {
      expect(lines(tableRows({ ...table, ownershipType }))).toContain(`Ownership: ${name}`);
    });

  it('tells a custom table that is not managed', () => {
    expect(lines(tableRows({ ...table, isCustom: true, isManaged: false }))).toEqual(expect.arrayContaining(['Origin: Custom', 'Managed: No']));
  });
});

const relationship = (schemaName: string, referencing: string, column: string, referenced: string) => ({
  SchemaName: schemaName, ReferencingEntityName: referencing, ReferencingAttribute: column, ReferencedEntityName: referenced,
  ReferencedAttribute: `${referenced}id`, ReferencedEntityNavigationPropertyName: '', ReferencingEntityNavigationPropertyName: '',
  RelationshipType: RelationshipType.OneToMany
});

const links: LinkEntityResponseModel = {
  OneToManyRelationships: [
    relationship('task_account', 'task', 'regardingobjectid', 'account'),
    relationship('contact_customer_accounts', 'contact', 'parentcustomerid', 'account')
  ],
  ManyToOneRelationships: [relationship('account_primary_contact', 'account', 'primarycontactid', 'contact')],
  ManyToManyRelationships: [{
    SchemaName: 'accountleads_association', IntersectEntityName: 'accountleads', Entity1LogicalName: 'account',
    Entity1IntersectAttribute: 'accountid', Entity2LogicalName: 'lead', Entity2IntersectAttribute: 'leadid'
  }]
};

const texts = (rows: PanelRow[]): string[] => rows.map(row => `${row.cells[0].text} ${row.separator} ${row.cells[1].text} / ${row.cells[2].text}`);

describe('relationRows', () => {
  it('writes each kind of relationship, ordered by the other table', () => {
    const rows = relationRows('account', links);

    expect(texts(rows.oneToMany)).toEqual([
      'contact . parentcustomerid / contact_customer_accounts', 'task . regardingobjectid / task_account'
    ]);
    expect(texts(rows.manyToOne)).toEqual(['primarycontactid → contact / account_primary_contact']);
    expect(texts(rows.manyToMany)).toEqual(['lead via accountleads / accountleads_association']);
  });

  it('takes the other side of a many-to-many relationship', () => {
    expect(texts(relationRows('lead', links).manyToMany)).toEqual(['account via accountleads / accountleads_association']);
  });
});

describe('search', () => {
  const properties = columnRows(columnOf(AttributeType.PICKLIST, { logicalName: 'industrycode', displayName: 'Industry' }));
  const rows = relationRows('account', links);
  const sections: PanelSection[] = [
    { id: 'choices', title: 'Choices', status: 'ready', rows: choiceRows([{ value: 7, label: 'Consulting' }, { value: 12, label: 'Law' }]) },
    { id: 'oneToMany', title: 'One to many', status: 'ready', rows: rows.oneToMany },
    { id: 'manyToMany', title: 'Many to many', status: 'loading', rows: [] }
  ];
  const found = (text: string) => search(properties, sections, text);

  it('keeps everything without a text', () => {
    expect(found('  ').rows).toBe(properties);
    expect(found('').sections.map(section => section.total)).toEqual([2, 2, 0]);
  });

  it('matches labels and values whatever the case', () => {
    expect(found('LOGICAL').rows.map(row => row.label)).toEqual(['Logical name']);
    expect(found('industryc').rows.map(row => row.label)).toEqual(['Logical name']);
  });

  it('matches the number and the label of a choice and hides the sections with nothing', () => {
    for (const text of ['consult', '7']) {
      const { sections: shown, matches } = found(text);
      expect(shown.map(section => [section.id, section.rows.length, section.total])).toEqual([['choices', 1, 2], ['manyToMany', 0, 0]]);
      expect(matches).toBe(1);
    }
  });

  it('matches every field of a relationship', () => {
    for (const text of ['regardingobjectid', 'task_acc', 'task']) {
      expect(found(text).sections[0].rows).toHaveLength(1);
    }
  });

  it('keeps every row of a section whose title matches', () => {
    expect(found('one to').sections[0].rows).toHaveLength(2);
  });
});
