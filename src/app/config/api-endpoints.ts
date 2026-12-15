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
    [AttributeType.STATUS]: 'StatusAttributeMetadata'
};

export const API_ENDPOINTS = {
    entities: {
        entityParameters: ['LogicalName', 'DisplayName', 'EntitySetName'],
        getResourceUrl(apiUrl: string) { return `${apiUrl}/api/data/v9.2/EntityDefinitions?$select=${this.entityParameters.join(',')}`; }
    },
    attributes: {
        attributeParameters: ['LogicalName', 'DisplayName', 'AttributeType'],
        getResourceUrl(apiUrl: string, entityLogicalName: string) { 
            // Simple standard approach for all entities
            return `${apiUrl}/api/data/v9.2/${entityKey(entityLogicalName)}/Attributes?$select=${this.attributeParameters.join(',')}&$filter=(IsValidForForm eq true and AttributeType ne 'Virtual' and AttributeType ne 'EntityName')`; 
        }
    },
    // Columns a link-entity can join on. Not filtered by IsValidForForm: primary keys are not valid for forms
    joinAttributes: {
        getResourceUrl(apiUrl: string, entityLogicalName: string) {
            return `${apiUrl}/api/data/v9.2/${entityKey(entityLogicalName)}/Attributes?$select=${API_ENDPOINTS.attributes.attributeParameters.join(',')}&$filter=(AttributeType ne 'Virtual' and AttributeType ne 'EntityName')`;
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
            return `${apiUrl}/api/data/v9.2/${entityKey(entityLogicalName)}?$select=LogicalName&$expand=OneToManyRelationships,ManyToOneRelationships`;
        }
    },
    execute: {
        getResourceUrl(apiUrl: string, entitySetName: string, xml: string) {
            return `${apiUrl}/api/data/v9.2/${entitySetName}?fetchXml=${xml}`;
        }
    }    
};