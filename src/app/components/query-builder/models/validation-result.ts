export interface ValidationResult {
    isValid: boolean;
    errors: string[];
}

export const VALID_RESULT: ValidationResult = {
    isValid: true,
    errors: [] as string[]
};

/** One result from several: valid when all are valid, with the errors of all of them in order. */
export function mergeResults(results: ValidationResult[]): ValidationResult {
    const errors = results.flatMap(result => result.errors);

    return {
        isValid: results.every(result => result.isValid),
        errors
    };
}

/** The result of a check that did not run to the end. A check that could not be made never counts as valid. */
export function couldNotCheck(error: unknown): ValidationResult {
    const message = (error as { message?: unknown } | null)?.message;
    const reason = typeof message === 'string' && message ? message : String(error);

    return {
        isValid: false,
        errors: [`Could not check: ${reason}`]
    };
}
