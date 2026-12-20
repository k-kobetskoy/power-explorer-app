export interface EntityModel {
    logicalName: string,
    displayName: string,
    entitySetName : string,
    /** The column of the primary key: the join column of an N:N link. */
    primaryIdAttribute?: string
}
