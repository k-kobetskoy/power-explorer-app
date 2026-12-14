export enum RelationshipType {
    OneToMany = 'OneToMany',
    ManyToOne = 'ManyToOne'
}

export interface LinkEntityResponseModel {
    OneToManyRelationships: RelationshipModel[],
    ManyToOneRelationships: RelationshipModel[],
}

export interface RelationshipModel {
    ReferencedEntityName: string, 
    ReferencedEntityNavigationPropertyName: string,
    ReferencedAttribute: string,
    
    SchemaName: string,
    
    ReferencingEntityName: string,
    ReferencingEntityNavigationPropertyName: string,
    ReferencingAttribute: string,    
    
    RelationshipType: RelationshipType
}


/** One relationship the way Dataverse sends it (the properties the app reads). */
export interface RelationshipResponse {
    ReferencedEntity?: string,
    ReferencedEntityNavigationPropertyName?: string,
    ReferencedAttribute?: string,
    SchemaName?: string,
    ReferencingEntity?: string,
    ReferencingEntityNavigationPropertyName?: string,
    ReferencingAttribute?: string
}

/** The response of the relationships request. */
export interface LinkEntityRawResponse {
    OneToManyRelationships?: RelationshipResponse[],
    ManyToOneRelationships?: RelationshipResponse[]
}
