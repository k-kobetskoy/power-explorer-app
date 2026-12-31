import { PicklistLabelModel } from "../picklist/picklist-label-model";

export interface StateResponseModel {
    Options: StateOption[];
}

export interface StateOption {
    Value: number;
    Label: PicklistLabelModel;
    /** The state of a status reason. Options of the state column have none */
    State?: number;
}

export interface StateModel {
    value: number;
    label: string;
    state?: number;
}
