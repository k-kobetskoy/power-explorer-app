import { PicklistDefinitionModel } from "./picklist-definition-model";

/** An option set as Dataverse returns it; a nested set is null when the attribute does not use it. */
export interface OptionSetModel {
    Options: PicklistDefinitionModel[] | null;
}

/** A picklist attribute: a local choice carries its options in `OptionSet`, a global choice in `GlobalOptionSet`. */
export interface PicklistResponseModel {
    OptionSet?: OptionSetModel | null;
    GlobalOptionSet?: OptionSetModel | null;
}
