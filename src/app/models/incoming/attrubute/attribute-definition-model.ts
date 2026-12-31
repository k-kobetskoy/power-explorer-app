import { DisplayNameModel } from "../environment/display-name-model";

export interface AttributeDefinitionModel {
    LogicalName: string,
    /** Asked for by the query of the result table only, not by the lists of join columns */
    SchemaName?: string,
    MetadataId: string,
    AttributeType: string,
    /** Tells the columns that share the type `Virtual`: `MultiSelectPicklistType`, `FileType`, `ImageType` */
    AttributeTypeName?: { Value?: string | null } | null,
    DisplayName: DisplayNameModel,
    IsValidForForm?: boolean,
    IsValidForRead?: boolean,
    AttributeOf?: string | null,
    RequiredLevel?: { Value?: string | null } | null,
}
