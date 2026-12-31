export interface AttributeModel {
    logicalName: string,
    displayName: string,  
    attributeType: string,
    /** Not loaded for the join columns of a link-entity */
    schemaName?: string,
    /** Required by the system or by the application. Not loaded for the join columns of a link-entity */
    required?: boolean,
    /** The column this one is a companion of, as `ownerid` of `owneridname`. Not loaded for the join columns of a link-entity */
    attributeOf?: string,
    referencedEntity?: string
}
