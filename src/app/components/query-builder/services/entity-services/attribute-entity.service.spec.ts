import { API_ENDPOINTS } from 'src/app/config/api-endpoints';
import { AttributeDefinitionModel } from 'src/app/models/incoming/attrubute/attribute-definition-model';
import { AttributeResponseModel } from 'src/app/models/incoming/attrubute/attribute-response-model';
import { isDateOnly, isQueryableAttribute, toDateColumns, toHierarchyKeys, toJoinColumns, toLookupTargets, toQueryableAttributeModels } from './attribute-entity.service';

describe('column list filter', () => {
  const column = (extra: Partial<AttributeDefinitionModel>): AttributeDefinitionModel =>
    ({ LogicalName: 'x', MetadataId: '', AttributeType: 'String', DisplayName: { UserLocalizedLabel: { Label: 'x' } } as any, ...extra });

  it('keeps a column that is valid for forms', () => {
    expect(isQueryableAttribute(column({ IsValidForForm: true, IsValidForRead: true, AttributeOf: null }))).toBe(true);
  });

  it('keeps a form column even when it has AttributeOf', () => {
    expect(isQueryableAttribute(column({ IsValidForForm: true, AttributeOf: 'ownerid' }))).toBe(true);
  });

  it('adds a readable column without AttributeOf that is not valid for forms (primary key)', () => {
    expect(isQueryableAttribute(column({ LogicalName: 'accountid', IsValidForForm: false, IsValidForRead: true, AttributeOf: null }))).toBe(true);
  });

  it('drops a companion column: AttributeOf set and not valid for forms', () => {
    expect(isQueryableAttribute(column({ LogicalName: 'owneridname', IsValidForForm: false, IsValidForRead: true, AttributeOf: 'ownerid' }))).toBe(false);
  });

  it('drops a column that is neither valid for forms nor readable', () => {
    expect(isQueryableAttribute(column({ IsValidForForm: false, IsValidForRead: false, AttributeOf: null }))).toBe(false);
  });

  it('requests the flags and filters on form or read validity', () => {
    const url = API_ENDPOINTS.attributes.getResourceUrl('https://test.example.invalid', 'account');
    expect(url).toContain('IsValidForForm,IsValidForRead,AttributeOf');
    expect(decodeURIComponent(url)).toContain('(IsValidForForm eq true or IsValidForRead eq true)');
  });
});

const definition = (LogicalName: string, AttributeType: string, typeName?: string, extra: Partial<AttributeDefinitionModel> = {}): AttributeDefinitionModel =>
  ({
    LogicalName, MetadataId: '', AttributeType, DisplayName: {} as AttributeDefinitionModel['DisplayName'],
    ...(typeName && { AttributeTypeName: { Value: typeName } }), ...extra
  });

describe('join columns (PER-153, PER-215)', () => {
  const response: AttributeResponseModel = {
    value: [
      definition('contactid', 'Uniqueidentifier'), definition('fullname', 'String'),
      definition('entityimage', 'Virtual', 'ImageType'), definition('pet_channels', 'Virtual', 'MultiSelectPicklistType'),
      definition('pet_contract', 'Virtual', 'FileType'), definition('statecodename', 'Virtual', 'VirtualType', { AttributeOf: 'statecode' }),
      definition('owneridtype', 'EntityName', 'EntityNameType')
    ]
  };

  it('asks the server for every column and leaves the sorting to the client', () => {
    const url = decodeURIComponent(API_ENDPOINTS.joinAttributes.getResourceUrl('https://test.example.invalid', 'contact'));

    expect(url).toContain('$select=LogicalName,DisplayName,AttributeType,AttributeTypeName');
    expect(url).not.toContain('$filter');
  });

  it('offers the MultiSelect, File and EntityName columns, and keeps the Image and the other Virtual ones apart', () => {
    const { usable, unsupported } = toJoinColumns(response);

    expect(usable.map(column => column.logicalName)).toEqual(['contactid', 'fullname', 'pet_channels', 'pet_contract', 'owneridtype']);
    expect(unsupported.map(column => column.logicalName)).toEqual(['entityimage', 'statecodename']);
  });

  it('tells the Virtual columns by the name of their type', () => {
    const types = Object.fromEntries(toJoinColumns(response).usable.map(column => [column.logicalName, column.attributeType]));

    expect(types).toEqual({
      contactid: 'Uniqueidentifier', fullname: 'String', pet_channels: 'MultiSelectPicklist', pet_contract: 'File', owneridtype: 'EntityName'
    });
  });

  it('leaves a Virtual column as Virtual when its type name is missing or unknown', () => {
    const { unsupported } = toJoinColumns({ value: [definition('a', 'Virtual'), definition('b', 'Virtual', 'SomethingNewType')] });

    expect(unsupported.map(column => column.attributeType)).toEqual(['Virtual', 'Virtual']);
  });
});

describe('column list of the forms (PER-215)', () => {
  it('asks for the type name and no longer filters Virtual on the server, but still leaves out EntityName', () => {
    const url = decodeURIComponent(API_ENDPOINTS.attributes.getResourceUrl('https://test.example.invalid', 'pet_project'));

    expect(url).toContain('AttributeTypeName');
    expect(url).not.toContain("'Virtual'");
    expect(url).toContain("AttributeType ne 'EntityName'");
  });

  it('keeps a MultiSelect column and drops the File, Image and other Virtual columns', () => {
    const columns = toQueryableAttributeModels({
      value: [
        definition('fullname', 'String', 'StringType', { IsValidForForm: true }),
        definition('pet_channels', 'Virtual', 'MultiSelectPicklistType', { IsValidForForm: true }),
        definition('pet_contract', 'Virtual', 'FileType', { IsValidForForm: true }),
        definition('pet_logo', 'Virtual', 'ImageType', { IsValidForForm: true }),
        definition('statecodename', 'Virtual', 'VirtualType', { IsValidForRead: true, AttributeOf: 'statecode' }),
        definition('pet_channelsname', 'Virtual', 'VirtualType', { IsValidForForm: true })
      ]
    });

    expect(columns.map(column => [column.logicalName, column.attributeType])).toEqual([
      ['fullname', 'String'], ['pet_channels', 'MultiSelectPicklist']
    ]);
  });
});

describe('lookup targets', () => {
  it('reads the tables of each lookup under the lower case name of the column', () => {
    expect(toLookupTargets({
      value: [
        { LogicalName: 'CreatedBy', Targets: ['systemuser'] },
        { LogicalName: 'customerid', Targets: ['account', 'contact'] },
        { LogicalName: 'nothing', Targets: null },
        { LogicalName: 'missing' }
      ]
    })).toEqual({ createdby: ['systemuser'], customerid: ['account', 'contact'], nothing: [], missing: [] });
  });

  it('survives an answer without a body', () => {
    expect(toLookupTargets(null!)).toEqual({});
    expect(toLookupTargets({} as never)).toEqual({});
  });

  it('asks the lookup columns of the entity for their targets, with the entity name encoded', () => {
    const url = API_ENDPOINTS.lookupTargets.getResourceUrl('https://test.example.invalid', "a'b");
    expect(url).toBe("https://test.example.invalid/api/data/v9.2/EntityDefinitions(LogicalName='a''b')/Attributes/Microsoft.Dynamics.CRM.LookupAttributeMetadata?$select=LogicalName,Targets");
  });
});

describe('hierarchy keys', () => {
  it('reads the referenced columns in lower case, once each', () => {
    expect(toHierarchyKeys({ value: [{ ReferencedAttribute: 'AccountId' }, { ReferencedAttribute: 'accountid' }, { ReferencedAttribute: null }, {}] })).toEqual(['accountid']);
  });

  it('gives an empty list, which is an answer, when there is no hierarchy or no body', () => {
    expect(toHierarchyKeys({ value: [] })).toEqual([]);
    expect(toHierarchyKeys(null!)).toEqual([]);
  });

  it('asks the one-to-many relationships of the entity for the hierarchical ones, with the entity name encoded', () => {
    const url = API_ENDPOINTS.hierarchyKeys.getResourceUrl('https://test.example.invalid', "a'b");
    expect(url).toBe("https://test.example.invalid/api/data/v9.2/EntityDefinitions(LogicalName='a''b')/OneToManyRelationships?$select=ReferencedAttribute&$filter=IsHierarchical eq true");
  });
});

describe('date columns (PER-175)', () => {
  it('reads the format and the behavior of each column under its name in lower case', () => {
    expect(toDateColumns({
      value: [
        { LogicalName: 'BirthDate', Format: 'DateOnly', DateTimeBehavior: { Value: 'DateOnly' } },
        { LogicalName: 'createdon', Format: 'DateAndTime', DateTimeBehavior: { Value: 'UserLocal' } }
      ]
    })).toEqual({
      birthdate: { format: 'DateOnly', behavior: 'DateOnly' },
      createdon: { format: 'DateAndTime', behavior: 'UserLocal' }
    });
  });

  it('leaves out what the answer does not say', () => {
    expect(toDateColumns({ value: [{ LogicalName: 'a', Format: null, DateTimeBehavior: null }, { LogicalName: 'b' }] }))
      .toEqual({ a: { format: undefined, behavior: undefined }, b: { format: undefined, behavior: undefined } });
  });

  it('gives an empty object, which is an answer, when there is no date column or no body', () => {
    expect(toDateColumns({ value: [] })).toEqual({});
    expect(toDateColumns(null!)).toEqual({});
  });

  it('counts only the behavior DateOnly as a column that holds a day', () => {
    expect(isDateOnly({ format: 'DateOnly', behavior: 'DateOnly' })).toBe(true);
    expect(isDateOnly({ format: 'DateAndTime', behavior: 'UserLocal' })).toBe(false);
    // Dataverse runs the operators of hours and minutes on it (PER-175)
    expect(isDateOnly({ format: 'DateOnly', behavior: 'UserLocal' })).toBe(false);
    expect(isDateOnly({ format: 'DateOnly', behavior: 'TimeZoneIndependent' })).toBe(false);
    expect(isDateOnly({ format: undefined, behavior: undefined })).toBe(false);
  });

  it('does not know a column the answer does not have', () => {
    expect(isDateOnly(undefined)).toBeUndefined();
  });

  it('asks the date attributes of the entity for the format and the behavior, with the entity name encoded', () => {
    const url = API_ENDPOINTS.dateColumns.getResourceUrl('https://test.example.invalid', "a'b");
    expect(url).toBe("https://test.example.invalid/api/data/v9.2/EntityDefinitions(LogicalName='a''b')/Attributes/Microsoft.Dynamics.CRM.DateTimeAttributeMetadata?$select=LogicalName,Format,DateTimeBehavior");
  });
});
