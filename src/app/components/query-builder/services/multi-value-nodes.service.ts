import { Injectable } from '@angular/core';
import { QueryNode } from '../models/query-node';
import { ValueAttributeData } from '../models/constants/attribute-data';
import { NodeTreeService } from './node-tree.service';

@Injectable({
    providedIn: 'root'
})
export class MultiValueNodesService {

    constructor(private nodeTreeService: NodeTreeService) { }

    processMultiValues(parentNode: QueryNode, valueString: string): void {
        if (!valueString || valueString.trim() === '') {
            return;
        }

        // Split input by comma, clean up values, and filter empty ones
        const values = valueString.split(',')
            .map(val => val.trim())
            .filter(val => val.length > 0);

        // Skip repeats within this batch and values the condition already has (case-insensitive)
        const seen = new Set(this.getValueNodes(parentNode).map(node =>
            (node.attributes$.value.find(a => a.editorName === ValueAttributeData.InnerText.EditorName)?.value$.value ?? '').toLowerCase()));
        const uniqueValues = values.filter(val => {
            const key = val.toLowerCase();
            if (seen.has(key)) return false;
            seen.add(key);
            return true;
        });

        this.nodeTreeService.addValueNodes(parentNode, uniqueValues);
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
