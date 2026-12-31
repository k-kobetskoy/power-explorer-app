import { AttributeType } from "../components/query-builder/models/constants/dataverse/attribute-types";

/**
 * A name placed inside quotes of an OData key such as `LogicalName='...'`: a quote is doubled, then
 * the name is encoded for the URL, so that a name cannot end the string or add to the address.
 */
export function odataName(name: string): string {
    return encodeURIComponent(name.replace(/'/g, "''"));
}

const entityKey = (entityLogicalName: string) => `EntityDefinitions(LogicalName='${odataName(entityLogicalName)}')`;
const attributeKey = (entityLogicalName: string, attributeName: string) =>
    `${entityKey(entityLogicalName)}/Attributes(LogicalName='${odataName(attributeName)}')`;

const OPTION_SET_TYPES: { [attributeType: string]: string } = {
    [AttributeType.STATE]: 'StateAttributeMetadata',
    [AttributeType.STATUS]: 'StatusAttributeMetadata',
    [AttributeType.MULTI_SELECT_PICKLIST]: 'MultiSelectPicklistAttributeMetadata'
};

export const API_ENDPOINTS = {
    entities: {
        entityParameters: ['LogicalName', 'DisplayName', 'EntitySetName', 'PrimaryIdAttribute', 'PrimaryNameAttribute'],
        getResourceUrl(apiUrl: string) { return `${apiUrl}/api/data/v9.2/EntityDefinitions?$select=${this.entityParameters.join(',')}`; }
    },
    attributes: {
        attributeParameters: ['LogicalName', 'DisplayName', 'AttributeType', 'AttributeTypeName'],
        // Extra fields the client needs: to tell companion columns apart (see toEntityColumns), the SchemaName that
        // matchfirstrowusingcrossapply links return their columns under, and the requirement level for the column picker
        columnParameters: ['SchemaName', 'IsValidForForm', 'IsValidForRead', 'AttributeOf', 'RequiredLevel'],
        getResourceUrl(apiUrl: string, entityLogicalName: string) {
            // Columns usable in a query: valid for forms or readable. Primary keys, versionnumber and the like
            // are readable but not valid for forms. The client decides which of them the lists offer.
            const select = [...this.attributeParameters, ...this.columnParameters].join(',');
            return `${apiUrl}/api/data/v9.2/${entityKey(entityLogicalName)}/Attributes?$select=${select}&$filter=(IsValidForForm eq true or IsValidForRead eq true)`;
        }
    },
    // The active main forms of a table and its active public views, for the filters of the column picker
    formColumns: {
        getResourceUrl(apiUrl: string, entityLogicalName: string) {
            return `${apiUrl}/api/data/v9.2/systemforms?$select=formxml&$filter=objecttypecode eq '${odataName(entityLogicalName)}' and type eq 2 and formactivationstate eq 1`;
        }
    },
    viewColumns: {
        getResourceUrl(apiUrl: string, entityLogicalName: string) {
            return `${apiUrl}/api/data/v9.2/savedqueries?$select=fetchxml&$filter=returnedtypecode eq '${odataName(entityLogicalName)}' and statecode eq 0 and querytype eq 0`;
        }
    },
    // Every column of the entity: the client sorts out the ones a link-entity can join on (see toJoinColumns).
    // Not filtered by IsValidForForm: primary keys are not valid for forms
    joinAttributes: {
        getResourceUrl(apiUrl: string, entityLogicalName: string) {
            return `${apiUrl}/api/data/v9.2/${entityKey(entityLogicalName)}/Attributes?$select=${API_ENDPOINTS.attributes.attributeParameters.join(',')}`;
        }
    },
    // The tables the lookup columns of an entity point to. Targets belongs to the lookup type, so the column list cannot ask for it
    lookupTargets: {
        getResourceUrl(apiUrl: string, entityLogicalName: string) {
            return `${apiUrl}/api/data/v9.2/${entityKey(entityLogicalName)}/Attributes/Microsoft.Dynamics.CRM.LookupAttributeMetadata?$select=LogicalName,Targets`;
        }
    },
    // The Format and the DateTimeBehavior of the date columns of an entity: they belong to the date type, so the column list cannot ask for them
    dateColumns: {
        getResourceUrl(apiUrl: string, entityLogicalName: string) {
            return `${apiUrl}/api/data/v9.2/${entityKey(entityLogicalName)}/Attributes/Microsoft.Dynamics.CRM.DateTimeAttributeMetadata?$select=LogicalName,Format,DateTimeBehavior`;
        }
    },
    // The columns that the hierarchical relationships of an entity point to: the only columns the hierarchy operators work on
    hierarchyKeys: {
        getResourceUrl(apiUrl: string, entityLogicalName: string) {
            return `${apiUrl}/api/data/v9.2/${entityKey(entityLogicalName)}/OneToManyRelationships?$select=ReferencedAttribute&$filter=IsHierarchical eq true`;
        }
    },
    // One table and one column, for the metadata panel. The column is read without $select and without a cast:
    // that answer also has the properties of the derived type, such as MaxLength or Targets
    tableDetails: {
        tableParameters: [
            'LogicalName', 'SchemaName', 'EntitySetName', 'DisplayName', 'DisplayCollectionName', 'Description',
            'PrimaryIdAttribute', 'PrimaryNameAttribute', 'OwnershipType', 'IsCustomEntity', 'IsManaged'
        ],
        getResourceUrl(apiUrl: string, entityLogicalName: string) {
            return `${apiUrl}/api/data/v9.2/${entityKey(entityLogicalName)}?$select=${this.tableParameters.join(',')}`;
        }
    },
    columnDetails: {
        getResourceUrl(apiUrl: string, entityLogicalName: string, attributeName: string) {
            return `${apiUrl}/api/data/v9.2/${attributeKey(entityLogicalName, attributeName)}`;
        }
    },
    picklist: {
        getResourceUrl(apiUrl: string, entityLogicalName: string, attributeName: string, attributeType: string) {
            const optionSetType = OPTION_SET_TYPES[attributeType] ?? 'PicklistAttributeMetadata';
            return `${apiUrl}/api/data/v9.2/${attributeKey(entityLogicalName, attributeName)}/Microsoft.Dynamics.CRM.${optionSetType}?$select=LogicalName&$expand=OptionSet,GlobalOptionSet`;
        }
    },
    boolean: {
        getResourceUrl(apiUrl: string, entityLogicalName: string, attributeName: string) {
            return `${apiUrl}/api/data/v9.2/${attributeKey(entityLogicalName, attributeName)}/Microsoft.Dynamics.CRM.BooleanAttributeMetadata/OptionSet?$select=TrueOption,FalseOption`;
        }
    },
    statecode: {
        getResourceUrl(apiUrl: string, entityLogicalName: string, attributeName: string) {
            return `${apiUrl}/api/data/v9.2/${attributeKey(entityLogicalName, attributeName)}/Microsoft.Dynamics.CRM.StateAttributeMetadata/OptionSet?$select=Options`;
        }
    },
    statuscode: {
        getResourceUrl(apiUrl: string, entityLogicalName: string, attributeName: string) {
            return `${apiUrl}/api/data/v9.2/${attributeKey(entityLogicalName, attributeName)}/Microsoft.Dynamics.CRM.StatusAttributeMetadata/OptionSet?$select=Options`;
        }
    },
    // For the filter of the lists. The table and column lists stay as they are: these are asked for only while the filter is on
    solutions: {
        getResourceUrl(apiUrl: string) {
            return `${apiUrl}/api/data/v9.2/solutions?$select=solutionid,uniquename,friendlyname,ismanaged&$expand=publisherid($select=publisherid,uniquename,friendlyname)&$filter=isvisible eq true`;
        }
    },
    // The tables (componenttype 1) and columns (2) of one solution, or of all visible solutions of one publisher
    solutionContent: {
        getResourceUrl(apiUrl: string, kind: 'solution' | 'publisher', id: string) {
            const owner = kind === 'solution'
                ? `_solutionid_value eq ${encodeURIComponent(id)}`
                : `solutionid/_publisherid_value eq ${encodeURIComponent(id)} and solutionid/isvisible eq true`;
            return `${apiUrl}/api/data/v9.2/solutioncomponents?$select=objectid,componenttype,rootcomponentbehavior&$filter=(componenttype eq 1 or componenttype eq 2) and ${owner}`;
        }
    },
    tableProperties: {
        getResourceUrl(apiUrl: string) {
            return `${apiUrl}/api/data/v9.2/EntityDefinitions?$select=LogicalName,MetadataId,IsCustomEntity,IsManaged,IsValidForAdvancedFind`;
        }
    },
    columnProperties: {
        getResourceUrl(apiUrl: string, entityLogicalName: string) {
            return `${apiUrl}/api/data/v9.2/${entityKey(entityLogicalName)}/Attributes?$select=LogicalName,MetadataId,IsCustomAttribute,IsManaged,IsValidForAdvancedFind,IsPrimaryId,IsPrimaryName`;
        }
    },
    link: {
        getResourceUrl(apiUrl: string, entityLogicalName: string) {
            return `${apiUrl}/api/data/v9.2/${entityKey(entityLogicalName)}?$select=LogicalName&$expand=OneToManyRelationships,ManyToOneRelationships,ManyToManyRelationships`;
        }
    },
    // Active views with a query only. Dataverse shows no inactive view, and a system view may have none
    views: {
        system: {
            getResourceUrl(apiUrl: string, entityLogicalName: string, queryTypes: readonly number[]) {
                const types = queryTypes.map(type => `querytype eq ${type}`).join(' or ');
                return `${apiUrl}/api/data/v9.2/savedqueries?$select=savedqueryid,name,description,querytype,isdefault&$filter=returnedtypecode eq '${odataName(entityLogicalName)}' and statecode eq 0 and fetchxml ne null and (${types})`;
            },
            getQueryUrl(apiUrl: string, id: string) { return `${apiUrl}/api/data/v9.2/savedqueries(${encodeURIComponent(id)})?$select=fetchxml`; }
        },
        personal: {
            getResourceUrl(apiUrl: string, entityLogicalName: string) {
                return `${apiUrl}/api/data/v9.2/userqueries?$select=userqueryid,name,description,querytype&$filter=returnedtypecode eq '${odataName(entityLogicalName)}' and statecode eq 0 and fetchxml ne null`;
            },
            getQueryUrl(apiUrl: string, id: string) { return `${apiUrl}/api/data/v9.2/userqueries(${encodeURIComponent(id)})?$select=fetchxml`; }
        }
    },
    timeZone: {
        getUserCodeUrl(apiUrl: string) {
            return `${apiUrl}/api/data/v9.2/usersettingscollection?$select=timezonecode&$filter=Microsoft.Dynamics.CRM.EqualUserId(PropertyName='systemuserid')`;
        },
        getRulesUrl(apiUrl: string, timeZoneCode: number) {
            return `${apiUrl}/api/data/v9.2/timezonerules?$filter=timezonedefinitionid/timezonecode eq ${timeZoneCode}`;
        }
    },
    records: {
        /** `query` is the OData query string, with its values encoded already. */
        getResourceUrl(apiUrl: string, entitySetName: string, query: string) {
            return `${apiUrl}/api/data/v9.2/${entitySetName}?${query}`;
        }
    },
    execute: {
        getResourceUrl(apiUrl: string, entitySetName: string, xml: string) {
            return `${apiUrl}/api/data/v9.2/${entitySetName}?fetchXml=${xml}`;
        }
    }    
};