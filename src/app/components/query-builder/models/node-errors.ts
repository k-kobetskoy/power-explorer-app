import { QueryNode } from './query-node';
import { ValidationResult } from './validation-result';

/** One error of a node, tied to the input of an attribute (see ErrorTarget). */
export interface NodeError {
    message: string;
    /** The editor name of the attribute whose input shows the error; empty when no input does. */
    field: string;
    afterLeave: boolean;
    /** Replaces NO_FIELD_NOTE in the form for an error that no input shows. */
    remedy?: string;
}

/** The errors of one node. A node of null is the query as a whole. */
export interface NodeErrors {
    node: QueryNode | null;
    errors: NodeError[];
}

/** The field of the values of a multi-value operator: they are value nodes, not an attribute of the condition. */
export const VALUES_FIELD = 'values';

export const NO_FIELD_NOTE = 'No field for it here, edit it in the XML.';

// Attributes the user knows by the label of their input, so their name does not need to be said
const SELF_EXPLAINING_ATTRIBUTES = new Set(['name', 'attribute', 'operator', 'alias', 'type', 'link-type', 'from', 'to']);

export function errorsOf(result: ValidationResult): NodeError[] {
    return result.errors.map((message, index) => ({
        message,
        field: result.targets?.[index]?.field ?? '',
        afterLeave: !!result.targets?.[index]?.afterLeave,
        ...(result.targets?.[index]?.remedy ? { remedy: result.targets[index].remedy } : {})
    }));
}

/** The message with the attribute it is about in front, as in `groupby="yes": The value must be a boolean.` */
export function describeError(node: QueryNode | null, error: NodeError): string {
    const attribute = node && error.field && !SELF_EXPLAINING_ATTRIBUTES.has(error.field) ? node.findAttribute(error.field) : undefined;

    return attribute ? `${attribute.editorName}="${attribute.value$.value ?? ''}": ${error.message}` : error.message;
}
