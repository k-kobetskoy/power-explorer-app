/**
 * The query of the store as specs set it up and read it. A node is a handle on its id: what it holds is read from
 * the state on each access, and what it is told to change is a command.
 */
import { TestBed } from '@angular/core/testing';
import { Observable } from 'rxjs';
import { filter, map, pairwise } from 'rxjs/operators';
import { changeState, removeNodes } from '../core/command';
import { ModelNode, attributeValue, createNode } from '../core/model-node';
import { addNode, duplicateNode, moveNode, setDisabled } from '../core/structure-commands';
import { removeAttribute, setAttribute } from '../core/field-commands';
import { indexOf } from '../core/tree-index';
import { canDuplicate, insertAll, moveTarget, wrap } from '../core/tree-operations';
import { collapseAll, expandAll, select, toggleExpanded } from '../core/view-commands';
import { IAttributeData } from '../models/constants/attribute-data';
import { AttributeNames } from '../models/constants/attribute-names';
import { QueryNodeData } from '../models/constants/query-node-data';
import { NODE_TYPES, NodeTag, findNodeTypeByLabel } from '../models/node-types';
import { QueryStore } from '../store/query-store';

export class TestNode {
  constructor(private readonly query: TestQuery, readonly id: string) {}

  /** The node as the state holds it now. */
  get model(): ModelNode {
    const node = indexOf(this.query.state.tree).byId.get(this.id);
    if (!node) throw new Error(`The node ${this.id} is not in the query`);
    return node;
  }

  get tagName(): NodeTag {
    return this.model.tag;
  }

  get nodeName(): string {
    return NODE_TYPES[this.model.tag].label;
  }

  get attributes(): ModelNode['attributes'] {
    return this.model.attributes;
  }

  get comments(): ModelNode['comments'] {
    return this.model.comments;
  }

  /** Only Parse writes comments in the app. */
  set comments(comments: ModelNode['comments']) {
    // The nodes off the path to this one stay the same objects, as after a command
    const visit = (node: ModelNode): ModelNode => {
      if (node.id === this.id) return { ...node, comments };
      const children = node.children.map(visit);
      return children.every((child, index) => child === node.children[index]) ? node : { ...node, children };
    };
    this.query.store.dispatch(state => ({ state: changeState(state, { tree: visit(state.tree) }) }));
  }

  /** What the node type offers to add under it. */
  get actions(): readonly string[] | undefined {
    return Object.values(QueryNodeData).find(data => data.TagName === this.tagName)?.Actions;
  }

  get disabled(): boolean | undefined {
    return this.model.disabled;
  }

  get parent(): TestNode | null {
    const parent = indexOf(this.query.state.tree).parentOf.get(this.id);
    return parent ? this.query.node(parent.id) : null;
  }

  get children(): TestNode[] {
    return this.model.children.map(child => this.query.node(child.id));
  }

  /** The node below this one in the tree, whether it is a child or not. */
  get next(): TestNode | null {
    const { nodes } = indexOf(this.query.state.tree);
    const following = nodes[nodes.indexOf(this.model) + 1];
    return following ? this.query.node(following.id) : null;
  }

  get level(): number {
    return this.parent ? this.parent.level + 1 : 0;
  }

  get isExpanded(): boolean {
    return !this.query.state.collapsedIds.has(this.id);
  }

  /** Whether every node above is open. */
  get visible(): boolean {
    const parent = this.parent;
    return !parent || (parent.isExpanded && parent.visible);
  }

  value(name: string): string | undefined {
    return attributeValue(this.model, name);
  }

  setAttribute(attribute: IAttributeData | string, value: string): void {
    this.query.store.dispatch(setAttribute(this.id, nameOf(attribute), value));
  }

  removeAttribute(attribute: IAttributeData | string): void {
    this.query.store.dispatch(removeAttribute(this.id, nameOf(attribute)));
  }
}

export class TestQuery {
  private readonly handles = new Map<string, TestNode>();

  constructor(readonly store: QueryStore) {}

  get state() {
    return this.store.state;
  }

  node(id: string): TestNode {
    let handle = this.handles.get(id);
    if (!handle) {
      handle = new TestNode(this, id);
      this.handles.set(id, handle);
    }
    return handle;
  }

  get root(): TestNode {
    return this.node(this.state.tree.id);
  }

  /** Every node, top to bottom. */
  nodes(): TestNode[] {
    return indexOf(this.state.tree).nodes.map(node => this.node(node.id));
  }

  get selectedNode(): TestNode {
    return this.node(this.state.selectedId);
  }

  set selectedNode(node: TestNode) {
    this.store.dispatch(select(node.id));
  }

  /** Each change of the query from now on. A query that replaces the whole one (Parse, Undo, reset) is not a change. */
  get changes$(): Observable<unknown> {
    return this.store.state$.pipe(pairwise(), filter(([before, after]) => before.tree !== after.tree && before.epoch === after.epoch));
  }

  /** The selected node, each time the selection moves to another one. */
  get selectedNode$(): Observable<TestNode> {
    return this.store.select(state => state.selectedId).pipe(map(id => this.node(id)));
  }

  /** As the "add" buttons do: under the selected node when there is no parent. */
  addNode(nodeName: string, parent: TestNode | null = null): TestNode {
    const tag = findNodeTypeByLabel(nodeName === 'Link' ? 'Link Entity' : nodeName)!.tag;
    return this.added(() => this.store.dispatch(addNode(parent?.id ?? this.state.selectedId, tag)));
  }

  addValueNode(condition: TestNode, value = ''): TestNode {
    return this.addValueNodes(condition, [value])[0];
  }

  /** Value nodes as given, without the checks of typing. The selection stays. */
  addValueNodes(condition: TestNode, values: readonly string[]): TestNode[] {
    if (!values.length) return [];

    let ids: string[] = [];
    this.store.dispatch((state, newId) => {
      const nodes = values.map(value => createNode(newId(), 'value', {
        attributes: value ? [{ name: AttributeNames.valueInnerText, value }] : []
      }));
      ids = nodes.map(node => node.id);
      return { state: changeState(state, { tree: insertAll(state.tree, condition.id, nodes), expand: [condition.id] }) };
    });
    return ids.map(id => this.node(id));
  }

  removeNode(node: TestNode): void {
    this.removeNodes([node]);
  }

  removeNodes(nodes: readonly TestNode[]): void {
    this.store.dispatch(state => ({ state: removeNodes(state, nodes.map(node => node.id)) }));
  }

  insertLinkAbove(node: TestNode, values: [IAttributeData, string][]): TestNode {
    return this.added(() => this.store.dispatch((state, newId) => {
      const link = createNode(newId(), 'link-entity', {
        attributes: values.map(([attribute, value]) => ({ name: attribute.EditorName, value }))
      });
      return { state: changeState(state, { tree: wrap(state.tree, node.id, link) }) };
    }));
  }

  canDuplicate(node: TestNode): boolean {
    return canDuplicate(this.state.tree, node.id);
  }

  duplicateNode(node: TestNode): TestNode | null {
    if (!this.canDuplicate(node)) return null;
    this.store.dispatch(duplicateNode(node.id));
    return this.selectedNode;
  }

  moveTarget(node: TestNode, offset: -1 | 1): TestNode | null {
    const target = moveTarget(this.state.tree, node.id, offset);
    return target ? this.node(target.id) : null;
  }

  moveNode(node: TestNode, offset: -1 | 1): boolean {
    if (!this.moveTarget(node, offset)) return false;
    this.store.dispatch(moveNode(node.id, offset));
    return true;
  }

  setDisabled(node: TestNode, disabled: boolean): void {
    this.store.dispatch(setDisabled(node.id, disabled));
  }

  toggleNode(node: TestNode): void {
    this.store.dispatch(toggleExpanded(node.id));
  }

  expandAll(): void {
    this.store.dispatch(expandAll());
  }

  collapseAll(): void {
    this.store.dispatch(collapseAll());
  }

  /** True for an added node until its form is closed. */
  isNewNode(node: TestNode): boolean {
    return this.store.isNewNode(node.id);
  }

  private added(change: () => void): TestNode {
    const before = indexOf(this.state.tree).byId;
    change();
    return this.nodes().find(node => !before.has(node.id))!;
  }
}

const queries = new WeakMap<QueryStore, TestQuery>();

export function testQuery(): TestQuery {
  const store = TestBed.inject(QueryStore);
  let query = queries.get(store);
  if (!query) {
    query = new TestQuery(store);
    queries.set(store, query);
  }
  return query;
}

function nameOf(attribute: IAttributeData | string): string {
  return typeof attribute === 'string' ? attribute : attribute.EditorName;
}
