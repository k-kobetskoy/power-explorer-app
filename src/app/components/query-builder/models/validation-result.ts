/** Where an error belongs in the form of its node. */
export interface ErrorTarget {
    /** The editor name of the attribute whose input shows the error. Empty: the error belongs to no input. */
    field: string;
    /** The error is about a missing value: a form that still counts the node as new shows it only after the user leaves the field. */
    afterLeave?: boolean;
    /** What to do about an error that no input shows. Replaces the general note of the form that sends the user to the XML. */
    remedy?: string;
}

export interface ValidationResult {
    isValid: boolean;
    errors: string[];
    /** Parallel to `errors`. Missing: no error is tied to an input. */
    targets?: ErrorTarget[];
    /** The check did not run to the end. The result says nothing about the name being right or wrong (see couldNotCheck). */
    couldNotCheck?: boolean;
}

export const VALID_RESULT: ValidationResult = {
    isValid: true,
    errors: [] as string[]
};

const NO_TARGET: ErrorTarget = { field: '' };

/** One result from several: valid when all are valid, with the errors of all of them in order. */
export function mergeResults(results: ValidationResult[]): ValidationResult {
    const errors = results.flatMap(result => result.errors);
    const merged: ValidationResult = {
        isValid: results.every(result => result.isValid),
        errors
    };

    if (results.some(result => result.couldNotCheck)) {
        merged.couldNotCheck = true;
    }

    if (results.some(result => result.targets)) {
        merged.targets = results.flatMap(result => result.errors.map((_, index) => result.targets?.[index] ?? NO_TARGET));
    }

    return merged;
}

/** An invalid result of one error, tied to the input of an attribute. */
export function invalidAt(message: string, field: string, options: Omit<ErrorTarget, 'field'> = {}): ValidationResult {
    return { isValid: false, errors: [message], targets: [{ field, ...options }] };
}

/** The result with its errors that are not tied to an input tied to this one. */
export function tiedTo(result: ValidationResult, field: string): ValidationResult {
    if (result.errors.length === 0) {
        return result;
    }

    return {
        ...result,
        targets: result.errors.map((_, index) => result.targets?.[index]?.field ? result.targets[index] : { ...result.targets?.[index], field })
    };
}

/** The result of a check that did not run to the end. A check that could not be made never counts as valid. */
export function couldNotCheck(error: unknown): ValidationResult {
    const message = (error as { message?: unknown } | null)?.message;
    const reason = typeof message === 'string' && message ? message : String(error);

    return {
        isValid: false,
        errors: [`Could not check: ${reason}`],
        couldNotCheck: true
    };
}
