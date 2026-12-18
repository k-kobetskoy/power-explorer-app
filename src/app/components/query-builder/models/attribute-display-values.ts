import { isFetchXmlFalse } from './fetch-xml-boolean';
import { BehaviorSubject, distinctUntilChanged, map, Observable, of, takeUntil } from "rxjs";
import { AttributeTreeViewDisplayStyle } from "./constants/attribute-tree-view-display-style";
import { NodeAttribute } from "./node-attribute";
export class AttributeDisplayValues {
    displayOnTreeView: boolean;
    treeViewDisplayValue$: Observable<string>;

    private readonly editorViewDisplayName: string;
    private readonly ignoreFalseValues: boolean;

    constructor(
        nodeAttribute: NodeAttribute,
        attributeValue$: BehaviorSubject<string>,
        editorViewDisplayName: string,
        treeViewDisplayName?: string,
        treeViewDisplayStyle: string = AttributeTreeViewDisplayStyle.none,
        ignoreFalseValues: boolean = false) {

        this.displayOnTreeView = treeViewDisplayStyle !== AttributeTreeViewDisplayStyle.none;
        this.editorViewDisplayName = editorViewDisplayName;
        this.ignoreFalseValues = ignoreFalseValues;

        // Initialize with empty observable by default
        this.treeViewDisplayValue$ = of('');

        switch (treeViewDisplayStyle) {
            case AttributeTreeViewDisplayStyle.onlyName:
                this.treeViewDisplayValue$ = attributeValue$.pipe(
                    distinctUntilChanged(),
                    map(value => {
                        if (value?.toString().trim().length === 0 || value === null) {
                            return '';
                        }

                        if (ignoreFalseValues) {
                            return !isFetchXmlFalse(value) ? `${treeViewDisplayName}` : '';
                        }

                        return `${treeViewDisplayName}`;
                    }), takeUntil(nodeAttribute.destroyed$)
                );
                break;
            case AttributeTreeViewDisplayStyle.nameWithValue:
                this.treeViewDisplayValue$ = attributeValue$.pipe(
                    distinctUntilChanged(),
                    map(value => {
                        if (value?.toString().trim().length === 0 || value === null) {
                            return '';
                        }

                        if (ignoreFalseValues) {
                            return !isFetchXmlFalse(value) ? `${treeViewDisplayName}:${value}` : '';
                        }

                        return `${treeViewDisplayName}:${value}`;
                    }), takeUntil(nodeAttribute.destroyed$)
                );
                break;
            case AttributeTreeViewDisplayStyle.onlyValue:
                this.treeViewDisplayValue$ = attributeValue$.pipe(
                    distinctUntilChanged(),
                    map(value => {
                        if (value?.toString().trim().length === 0 || value === null) {
                            return '';
                        }

                        if (ignoreFalseValues) {
                            return !isFetchXmlFalse(value) ? `${value}` : '';
                        }

                        return `${value}`;
                    }), takeUntil(nodeAttribute.destroyed$)
                );
                break;
            case AttributeTreeViewDisplayStyle.alias:
                this.treeViewDisplayValue$ = attributeValue$.pipe(
                    distinctUntilChanged(),
                    map(value => {
                        if (value?.toString().trim().length === 0 || value === null) {
                            return '';
                        }

                        if (ignoreFalseValues) {
                            return !isFetchXmlFalse(value) ? `(${value})` : '';
                        }

                        return `(${value})`;
                    }), takeUntil(nodeAttribute.destroyed$)
                );
                break;
            case AttributeTreeViewDisplayStyle.none:
            default:
                // Keep the default empty observable
                break;
        }

    }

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

/** Escapes a value for a double-quoted XML attribute: &, <, >, " and the line breaks and tabs that an XML parser would turn into spaces. */
export function escapeXmlAttribute(value: string): string {
    return escapeXmlText(value).replace(/"/g, '&quot;')
        .replace(/\n/g, '&#10;').replace(/\r/g, '&#13;').replace(/\t/g, '&#9;');
}

/** Escapes XML element text: &, < and >. */
export function escapeXmlText(value: string): string {
    return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
