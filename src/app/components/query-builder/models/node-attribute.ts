import { BehaviorSubject, Subject } from 'rxjs';
import { AttributeDisplayValues as AttributeDisplayValues } from './attribute-display-values';
import { QueryNode } from './query-node';
import { IAttributeData } from './constants/attribute-data';
import { QueryNodeData } from './constants/query-node-data';

export class NodeAttribute {
    parentNode: QueryNode;
    editorName: string;
    order: number;
    /** `false`: kept on the node but not written to the FetchXML. */
    render: boolean;
    value$ = new BehaviorSubject<string>('');
    attributeDisplayValues: AttributeDisplayValues;
    destroyed$ = new Subject<void>();

    constructor(
        node: QueryNode,
        attributeData: IAttributeData,
        value?: string
    ) {
        this.parentNode = node;
        this.editorName = attributeData.EditorName;
        this.order = attributeData.Order!;
        this.render = attributeData.Render ?? true;
        if (value) {
            this.value$.next(value);
        }

        this.attributeDisplayValues = new AttributeDisplayValues(
            this,
            this.value$,
            attributeData.EditorName,
            attributeData.TreeViewName,
            attributeData.TreeViewDisplayStyle,
            attributeData.IgnoreFalseValues ?? false
        );
    }

    dispose() {
        this.destroyed$.next();
        this.destroyed$.complete();
    }


    getRootNode(): QueryNode {
        if (this.parentNode.nodeName === QueryNodeData.Fetch.NodeName) {
            return this.parentNode;
        }

        return this.parentNode.rootNode!;
    }
}
