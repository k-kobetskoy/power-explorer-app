/** What an add did: how many values were new and how many were already in the list. */
export interface AddValuesResult {
    added: number;
    duplicates: number;
}

/** Text that comes from a spreadsheet or a list file: it has a line break or a tab. */
export function isPastedList(text: string): boolean {
    return /[\n\r\t]/.test(text ?? '');
}

/** The values of a pasted list: one per line or cell, trimmed, without empty ones. Commas stay inside a value. */
export function splitPastedList(text: string): string[] {
    return (text ?? '').split(/\r\n|\r|\n|\t/).map(value => value.trim()).filter(value => value.length > 0);
}

/** The values of typed text: separated by commas, trimmed, without empty ones. */
export function splitTypedValues(text: string): string[] {
    return (text ?? '').split(',').map(value => value.trim()).filter(value => value.length > 0);
}
