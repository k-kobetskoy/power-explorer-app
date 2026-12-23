import { escapeXmlAttribute } from './xml-escape';

export class AttributeDisplayValues {
    constructor(
        private readonly editorViewDisplayName: string,
        private readonly ignoreFalseValues: boolean = false) { }

    /** The attribute as it appears in FetchXML (`name="value"`), or '' when it is omitted. */
    getEditorViewDisplayValueFor(value: string): string {
        return this.getEditorViewDisplayValue(value, this.editorViewDisplayName, this.ignoreFalseValues);
    }

    getEditorViewDisplayValue(value: string, editorViewDisplayName: string, ignoreFalseValues: boolean): string {
        if (value === null || value === undefined || value.length === 0) {
            return '';
        }

        if (ignoreFalseValues) {
            return value !== 'false' && value !== '0' ? `${editorViewDisplayName}="${escapeXmlAttribute(value)}"` : '';
        }

        return `${editorViewDisplayName}="${escapeXmlAttribute(value)}"`;
    }
}
