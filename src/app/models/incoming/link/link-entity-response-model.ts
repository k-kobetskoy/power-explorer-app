export enum RelationshipType {
    OneToMany = 'OneToMany',
    ManyToOne = 'ManyToOne',
    ManyToMany = 'ManyToMany'
}

export interface LinkEntityResponseModel {
    /** The entity the relationships belong to. */
    LogicalName?: string,
    OneToManyRelationships: RelationshipModel[],
    ManyToOneRelationships: RelationshipModel[],
    ManyToManyRelationships?: ManyToManyModel[],
}

/** An N:N relationship: the two entities and the columns of the intersect entity that point to each of them. */
export interface ManyToManyModel {
    SchemaName: string,
    IntersectEntityName: string,
    Entity1LogicalName: string,
    Entity1IntersectAttribute: string,
    /** The collection of Entity2 records on an Entity1 record, as `$expand` names it. */
    Entity1NavigationPropertyName?: string,
    Entity2LogicalName: string,
    Entity2IntersectAttribute: string,
    Entity2NavigationPropertyName?: string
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

/** One N:N relationship the way Dataverse sends it (the properties the app reads). */
export interface ManyToManyResponse {
    SchemaName?: string,
    IntersectEntityName?: string,
    Entity1LogicalName?: string,
    Entity1IntersectAttribute?: string,
    Entity1NavigationPropertyName?: string,
    Entity2LogicalName?: string,
    Entity2IntersectAttribute?: string,
    Entity2NavigationPropertyName?: string
}

/** The response of the relationships request. */
export interface LinkEntityRawResponse {
    LogicalName?: string,
    OneToManyRelationships?: RelationshipResponse[],
    ManyToOneRelationships?: RelationshipResponse[],
    ManyToManyRelationships?: ManyToManyResponse[]
}
