import { INodeValidator } from '../services/attribute-services/abstract/i-node-validator';
import { BehaviorSubject, Observable, Subject } from "rxjs";
import { distinctUntilChanged, map, startWith } from "rxjs/operators";
import { NodeAttribute } from "./node-attribute";
import { INodeData, QueryNodeData } from "./constants/query-node-data";
import { IAttributeData } from "./constants/attribute-data";
import { IAttributeFactory } from "../services/attribute-services/abstract/i-attribute-validators-factory";
import { ValidationResult } from './validation-result';
import { newNodeId } from './query-snapshot';

/** `owner`: the entity of a column, squeezed first; `rest`: what follows it; `muted`: a part that is less important. */
export interface LabelPart {
    text: string;
    kind?: 'owner' | 'rest' | 'muted';
}

/**
 * XML comments of an element, as written between `<!--` and `-->`. `before` and `after` are the comments next to
 * the element, `inside` the ones after its last child (or in an element without children). Not shown in the UI.
 */
export interface NodeComments {
    before: string[];
    after: string[];
    inside: string[];
}

export class QueryNode {
    rootNode: QueryNode | null;
    defaultNodeDisplayValue: string;
    order: number;
    attributes$: BehaviorSubject<NodeAttribute[]> = new BehaviorSubject<NodeAttribute[]>([]);
    expandable: boolean;
    nodeName: string; // Fetch, Entity+, Condition +, Attribute +, Filter +/-, Link, Order, Value +
    tagName: string; // fetch, entity, condition, attribute, filter, link, order, value
    /** Known by this while the node lives; a snapshot of the query keeps it, so a rebuilt node is still the same node. */
    id: string = newNodeId();
    actions?: string[];
    level: number;
    isExpanded: boolean;
    comments?: NodeComments;
    /** Turned off: the node and its subtree stay in the query but are not part of what it asks for. */
    disabled?: boolean;
    next?: QueryNode | null;
    // This is the parent node not the node above. A link-entity can get a new parent (see NodeTreeService.insertLinkAbove).
    private _parent: QueryNode | null = null;
    private readonly parentChanged$ = new Subject<void>();

    get parent(): QueryNode | null {
        return this._parent;
    }

    set parent(value: QueryNode | null) {
        if (value !== this._parent) {
            this._parent = value;
            this.parentChanged$.next();
        }
    }
    visible: boolean;
    entitySetName$: BehaviorSubject<string | null> = new BehaviorSubject<string | null>(null);
    nodeDisplayValue$: Observable<string>;
    /** The label cut into parts, so that the tree can style them: the entity of a column (`c` in `c.lastname`), the role of an attribute (`sum`). */
    nodeLabelParts$: Observable<LabelPart[]>;

    validators: INodeValidator[];
    validationResult$: Observable<ValidationResult>;

    private readonly attributeFactory: IAttributeFactory;

    destroyed$ = new Subject<void>();

    /**
     * Set by NodeTreeService on the root node of the active tree. Called whenever an attribute
     * of any node in that tree is added, removed or changes its value. Null on detached trees.
     */
    onTreeChanged: (() => void) | null = null;

    constructor(
        nodeData: INodeData,
        attributeFactory: IAttributeFactory,
        nodeValidators: INodeValidator[],
        rootNode: QueryNode | null
    ) {
        this.expandable = false;
        this.level = 0;
        this.visible = true;
        this.isExpanded = true;
        this.next = null;

        this.defaultNodeDisplayValue = nodeData.NodeName;
        this.nodeName = nodeData.NodeName;
        this.tagName = nodeData.TagName;
        this.order = nodeData.Order;
        this.actions = nodeData.Actions;

        this.attributeFactory = attributeFactory;
        this.validators = nodeValidators;
        this.rootNode = rootNode;
    }

    getRootNode(): QueryNode {
        if (this.nodeName === QueryNodeData.Fetch.NodeName) {
            return this;
        }

        return this.rootNode!;
    }

    getParentEntity(node: QueryNode = this): QueryNode | null {
        if (node.nodeName === QueryNodeData.Fetch.NodeName) {
            return null;
        }

        const parent = node.parent;

        if (!parent) {
            return null; // Return null instead of throwing an error
        }

        if (parent?.nodeName === QueryNodeData.Entity.NodeName || parent?.nodeName === QueryNodeData.Link.NodeName) {
            return parent;
        } else {
            return this.getParentEntity(parent);
        }
    }

    /** The entity or link-entity this node hangs under, now and after the node gets another parent. */
    parentEntity$(): Observable<QueryNode | null> {
        return this.parentChanged$.pipe(
            startWith(undefined),
            map(() => this.getParentEntity()),
            distinctUntilChanged()
        );
    }

    setAttribute(attributeData: IAttributeData, value: string): void {
        try {
            const attribute = this.findAttribute(attributeData.EditorName);

            if (!attribute) {
                this.createAttributeWithValue(attributeData.EditorName, value);
                return;
            }

            if (attribute.value$.value !== value) {
                attribute.value$.next(value);
                this.notifyTreeChanged();
            }
        } catch (error) {
            console.error(`[QueryNode] Error in setAttribute: ${error}`);
        }
    }

    // The value is set before the attribute is published: forms copy it into their inputs as soon as
    // attributes$ emits, so an empty value there would wipe what the user has just entered
    private createAttributeWithValue(attributeName: string, value: string): void {
        const attribute = this.attributeFactory.createAttribute(attributeName, this);
        attribute.value$.next(value);
        this.addAttribute(attribute);
    }

    findAttribute(attributeName: string): NodeAttribute | undefined {
        const attribute = this.attributes$.value.find(a => a.editorName === attributeName);
        return attribute;
    }

    removeAttribute(attributeName: string): void {
        const attributes = this.attributes$.value;
        const index = attributes.findIndex(a => a.editorName === attributeName);
        
        if (index !== -1) {
            const attributeToRemove = attributes[index];
            attributeToRemove.dispose(); // Clean up subscriptions
            this.attributes$.next(attributes.filter((_, i) => i !== index));
            this.notifyTreeChanged();
        }
    }

    addAttribute(attribute: NodeAttribute): void {
        // Always a new array: subscribers compare emissions, so the emitted one must never be mutated.
        // The sort is stable, so attributes of the same order (unknown ones) keep their insertion order
        const attributes = [...this.attributes$.value, attribute].sort((a, b) => a.order - b.order);

        this.attributes$.next(attributes);
        this.notifyTreeChanged();
    }

    private notifyTreeChanged(): void {
        (this.rootNode ?? this).onTreeChanged?.();
    }

    public dispose(): void {
        this.attributes$.value.forEach(attribute => attribute.dispose());
        this.destroyed$.next();
        this.destroyed$.complete();
    }
}