import { Injectable } from '@angular/core';
import { QueryNode } from '../models/query-node';
import { ValueAttributeData } from '../models/constants/attribute-data';
import { NodeTreeService } from './node-tree.service';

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

@Injectable({
    providedIn: 'root'
})
export class MultiValueNodesService {

    constructor(private nodeTreeService: NodeTreeService) { }

    /** Adds the comma-separated values of typed text. */
    processMultiValues(parentNode: QueryNode, valueString: string): AddValuesResult {
        return this.addValues(parentNode, splitTypedValues(valueString));
    }

    /** Adds the values of a pasted list: one per line or cell. */
    processPastedList(parentNode: QueryNode, text: string): AddValuesResult {
        return this.addValues(parentNode, splitPastedList(text));
    }

    /** The text of a value node: an empty value node has none. */
    valueOf(valueNode: QueryNode): string {
        return valueNode.attributes$.value.find(a => a.editorName === ValueAttributeData.InnerText.EditorName)?.value$.value ?? '';
    }

    private addValues(parentNode: QueryNode, values: string[]): AddValuesResult {
        // Skip repeats within this batch and values the condition already has (case-insensitive)
        const seen = new Set(this.getValueNodes(parentNode).map(node => this.valueOf(node).toLowerCase()));
        const uniqueValues = values.filter(val => {
            const key = val.toLowerCase();
            if (seen.has(key)) return false;
            seen.add(key);
            return true;
        });

        this.nodeTreeService.addValueNodes(parentNode, uniqueValues);

        return { added: uniqueValues.length, duplicates: values.length - uniqueValues.length };
    }

    getValueNodes(conditionNode: QueryNode): QueryNode[] {
        if (!conditionNode) return [];

        const valueNodes: QueryNode[] = [];
        let currentNode = conditionNode.next;

        // Traverse next nodes to find all value nodes that are direct children
        while (currentNode && currentNode.level > conditionNode.level) {
            if (currentNode.nodeName === 'Value' && currentNode.parent === conditionNode) {
                valueNodes.push(currentNode);
            }
            currentNode = currentNode.next;
        }

        return valueNodes;
    }

    clearValueNodes(conditionNode: QueryNode): void {
        if (!conditionNode) return;

        try {
            this.nodeTreeService.removeNodes(this.getValueNodes(conditionNode));
        } catch (error) {
            console.error('Error removing nodes:', error);
        }
    }
}
