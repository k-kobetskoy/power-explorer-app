export interface AttributeModel {
    logicalName: string,
    displayName: string,  
    attributeType: string,
    /** Not loaded for the join columns of a link-entity */
    schemaName?: string,
    referencedEntity?: string  
}
