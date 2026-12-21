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
        entityParameters: ['LogicalName', 'DisplayName', 'EntitySetName', 'PrimaryIdAttribute'],
        getResourceUrl(apiUrl: string) { return `${apiUrl}/api/data/v9.2/EntityDefinitions?$select=${this.entityParameters.join(',')}`; }
    },
    attributes: {
        attributeParameters: ['LogicalName', 'DisplayName', 'AttributeType', 'AttributeTypeName'],
        // Extra fields the client needs: to drop companion columns (see toAttributeModels), and the SchemaName that
        // matchfirstrowusingcrossapply links return their columns under
        columnParameters: ['SchemaName', 'IsValidForForm', 'IsValidForRead', 'AttributeOf'],
        getResourceUrl(apiUrl: string, entityLogicalName: string) {
            // Columns usable in a query: valid for forms or readable. Primary keys, versionnumber and the like
            // are readable but not valid for forms. Companion columns (AttributeOf set) and the Virtual columns that
            // a query cannot use (File, Image, the rest) are dropped on the client: only a MultiSelect is told by AttributeTypeName.
            const select = [...this.attributeParameters, ...this.columnParameters].join(',');
            return `${apiUrl}/api/data/v9.2/${entityKey(entityLogicalName)}/Attributes?$select=${select}&$filter=((IsValidForForm eq true or IsValidForRead eq true) and AttributeType ne 'EntityName')`;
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
    link: {
        getResourceUrl(apiUrl: string, entityLogicalName: string) {
            return `${apiUrl}/api/data/v9.2/${entityKey(entityLogicalName)}?$select=LogicalName&$expand=OneToManyRelationships,ManyToOneRelationships,ManyToManyRelationships`;
        }
    },
    execute: {
        getResourceUrl(apiUrl: string, entitySetName: string, xml: string) {
            return `${apiUrl}/api/data/v9.2/${entitySetName}?fetchXml=${xml}`;
        }
    }    
};