import { ModelNode, attributeValue } from '../core/model-node';

/** One error of a node, tied to the input of an attribute. */
export interface NodeError {
    message: string;
    /** The editor name of the attribute whose input shows the error; empty when no input does. */
    field: string;
    /** The error is about a missing value: a form that still counts the node as new shows it only after the user leaves the field. */
    afterLeave: boolean;
    /** Replaces NO_FIELD_NOTE in the form for an error that no input shows. */
    remedy?: string;
}

/** The errors of one node. A node of null is the query as a whole. */
export interface NodeErrors {
    node: ModelNode | null;
    /** The label of the node as the tree shows it; '' for the query as a whole. */
    label: string;
    errors: NodeError[];
}

/** The field of the values of a multi-value operator: they are value nodes, not an attribute of the condition. */
export const VALUES_FIELD = 'values';

export const NO_FIELD_NOTE = 'No field for it here, edit it in the XML.';

// Attributes the user knows by the label of their input, so their name does not need to be said
const SELF_EXPLAINING_ATTRIBUTES = new Set(['name', 'attribute', 'operator', 'alias', 'type', 'link-type', 'from', 'to']);

/** The message with the attribute it is about in front, as in `groupby="yes": The value must be a boolean.` */
export function describeError(node: ModelNode | null | undefined, error: NodeError): string {
    const value = node && error.field && !SELF_EXPLAINING_ATTRIBUTES.has(error.field) ? attributeValue(node, error.field) : undefined;

    return value !== undefined ? `${error.field}="${value}": ${error.message}` : error.message;
}
