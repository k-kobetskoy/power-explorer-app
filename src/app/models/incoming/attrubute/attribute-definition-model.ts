import { DisplayNameModel } from "../environment/display-name-model";

export interface AttributeDefinitionModel {
    LogicalName: string,
    MetadataId: string,
    AttributeType: string,
    DisplayName: DisplayNameModel,
    IsValidForForm?: boolean,
    IsValidForRead?: boolean,
    AttributeOf?: string | null,
}
