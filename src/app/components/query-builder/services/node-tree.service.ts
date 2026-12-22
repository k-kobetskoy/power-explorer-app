import { activeDescendants } from '../models/active-nodes';
import { Injectable, inject } from '@angular/core';
import { BehaviorSubject, Observable, combineLatest, of, Subject, Subscription, merge } from 'rxjs';
import { QueryNodeTree } from '../models/query-node-tree';
import { QueryNode } from '../models/query-node';
import { QueryNodeData } from '../models/constants/query-node-data';
import { ConditionAttributeData, IAttributeData, LinkAttributeData, ValueAttributeData } from '../models/constants/attribute-data';
import { FilterStaticData } from '../models/constants/ui/filter-static-data';
import { NodeFactoryService } from './attribute-services/node-factory.service';
import { VALID_RESULT, ValidationResult, ValidationService, stateErrors, stateResult } from './validation.service';
import { NodeErrors } from '../models/node-errors';
import { AttributeNames } from '../models/constants/attribute-names';
import { tap, shareReplay, map, startWith, distinctUntilChanged, switchMap } from 'rxjs/operators';
import { DefaultTopService } from 'src/app/services/default-top.service';
import { ColumnPlan, buildColumnPlan } from './result-table/column-plan';
import { NodeWarnings, QueryWarnings, findNodeWarnings, isAggregateQuery, usedSiblingNames, warningMessages } from './query-warnings';
import { AttributeEntityService } from './entity-services/attribute-entity.service';
import { linkJoinWarnings$ } from '../control-panel/query-forms/helpers/join-type-warnings';
import { DuplicateAttributesService } from 'src/app/services/duplicate-attributes.service';
import { DEFAULT_FILTER_LINK_TYPE } from '../models/filtering-link';
import { RenderedXml } from '../models/rendered-xml';
import { childrenOf, findNodeByPath, selectionPathOf } from './selection-path';
import { NodeTag, canBeTurnedOff } from '../models/node-types';
import { QueryTreeBuilderService } from './query-tree-builder.service';
import { snapshotOfNode } from './query-snapshot-reader';
import { withNewIds } from '../models/query-snapshot';
@Injectable({ providedIn: 'root' })
export class NodeTreeService {
  private readonly treeBuilder = inject(QueryTreeBuilderService);

  // Null only until initializeNodeTree runs in the constructor, which also selects the root
  private _nodeTree$: BehaviorSubject<QueryNodeTree> = new BehaviorSubject<QueryNodeTree>(null!);

  xmlRequest$: BehaviorSubject<string> = new BehaviorSubject<string>('');

  /** The last render of the tree: the text of xmlRequest$ and the place of each node in it. Emits right after xmlRequest$. */
  renderedXml$: BehaviorSubject<RenderedXml | null> = new BehaviorSubject<RenderedXml | null>(null);

  private _selectedNode$: BehaviorSubject<QueryNode> = new BehaviorSubject<QueryNode>(null!);

  /** Validation of the whole query. One stream for the lifetime of the service; it follows tree replacements. */
  validationResult$: Observable<ValidationResult>;

  /** The errors that keep the query from running, per node (see stateErrors). Built from the same verdicts as validationResult$. */
  errorGroups$: Observable<NodeErrors[]>;

  /**
   * Nodes made by addNode whose form has not been closed yet. A form does not show the missing values of such a node:
   * it was just added and is empty by nature.
   */
  private readonly newNodes = new WeakSet<QueryNode>();

  // Keeps the validation active even if the UI doesn't subscribe yet
  private validationSubscription: Subscription | null = null;

  private _treeChanged$ = new Subject<void>();

  /**
   * The structural warnings (see query-warnings.ts) with the field each is about. One run serves the tree
   * (warnings$) and the forms, which show a warning under its field.
   */
  readonly fieldWarnings$: Observable<NodeWarnings> = merge(this._nodeTree$, this._treeChanged$).pipe(
    map(() => findNodeWarnings(this._nodeTree$.value?.root)),
    shareReplay({ bufferSize: 1, refCount: true })
  );

  /**
   * Warnings of the whole query (see query-warnings.ts). Separate from validationResult$ on purpose:
   * a warning never disables Execute and never makes an entity unfit for loading metadata.
   * Parse replaces the tree without treeChanged$, so nodeTree$ is watched as well.
   */
  readonly warnings$: Observable<QueryWarnings> = combineLatest([
    this.fieldWarnings$.pipe(map(warningMessages)),
    // Column types come from the metadata of the environment, so they arrive later than the structural warnings
    this.joinTypeWarnings$()
  ]).pipe(
    map(([structural, joinTypes]) => mergeWarnings(structural, joinTypes)),
    shareReplay({ bufferSize: 1, refCount: true })
  );

  /**
   * Link-entity nodes whose From and To are of different types (see linkJoinWarnings$). The streams of the nodes
   * live while the set of link-entity nodes stays the same; edits to their attributes are followed by the streams.
   */
  private joinTypeWarnings$(): Observable<QueryWarnings> {
    return merge(this._nodeTree$, this._treeChanged$).pipe(
      map(() => linkEntityNodes(this._nodeTree$.value?.root)),
      distinctUntilChanged((a, b) => a.length === b.length && a.every((node, index) => node === b[index])),
      switchMap(nodes => nodes.length ? combineLatest(nodes.map(node =>
        linkJoinWarnings$(node, { load: name => this.attributeService.getJoinAttributes(name), retryOn$: this.attributeService.changes$ }).pipe(
          startWith([] as string[]),
          map(messages => [node, messages] as const)))
      ) : of([] as (readonly [QueryNode, string[]])[])),
      map(entries => new Map(entries.filter(([, messages]) => messages.length)) as QueryWarnings),
      startWith(new Map() as QueryWarnings)
    );
  }

  /**
   * Emits when the query changes: a node is added or removed, or an attribute of a node is added,
   * removed or changes its value. Not emitted for a tree replaced by Parse (see replaceNodeTree).
   */
  public get treeChanged$(): Observable<void> {
    return this._treeChanged$.asObservable();
  }

  public get selectedNode$(): Observable<QueryNode> {
    return this._selectedNode$.asObservable();
  }

  public get selectedNode(): QueryNode {
    return this._selectedNode$.value;
  }

  public set selectedNode$(value: QueryNode) {
    if (value != this._selectedNode$.value) {
      this._selectedNode$.next(value);
    }
  }

  constructor(
    private nodeFactory: NodeFactoryService,
    private validationService: ValidationService,
    private defaultTopService: DefaultTopService,
    private duplicateAttributes: DuplicateAttributesService,
    private attributeService: AttributeEntityService
  ) {
    this.initializeNodeTree();

    this.setupValidation();
  }

  private setupValidation() {
    // shareReplay keeps the latest result for late subscribers (the Execute button)
    const state$ = this.validationService.setupNodeTreeState(this._nodeTree$)
      .pipe(
        shareReplay({ bufferSize: 1, refCount: false })
      );
    this.validationResult$ = state$.pipe(map(stateResult), shareReplay({ bufferSize: 1, refCount: false }));
    this.errorGroups$ = state$.pipe(map(stateErrors), shareReplay({ bufferSize: 1, refCount: false }));

    this.validationSubscription = this.validationResult$.subscribe();
  }

  getNodeTree(): BehaviorSubject<QueryNodeTree> {
    if (this._nodeTree$.value) {
      return this._nodeTree$;
    }

    this.initializeNodeTree();

    return this._nodeTree$;
  }

  initializeNodeTree() {
    if (this._nodeTree$.value) {
      return;
    }

    const nodeTree = new QueryNodeTree();

    const rootNode = this.nodeFactory.createNode(QueryNodeData.Fetch.NodeName, null);

    nodeTree.root = rootNode;
    rootNode.onTreeChanged = () => this._treeChanged$.next();

    this._nodeTree$.next(nodeTree);

    this._selectedNode$.next(rootNode);

    const defaultTop = this.defaultTopService.top;
    if (defaultTop !== null) {
      rootNode.addAttribute(this.nodeFactory.createAttribute(rootNode, AttributeNames.rootTop, String(defaultTop)));
    }

    this.addNode(QueryNodeData.Entity.NodeName);
  }

  addNode(newNodeName: string, parent: QueryNode | null = null): QueryNode {
    // Map "Link" action to "Link Entity" node name
    if (newNodeName === 'Link') {
      newNodeName = 'Link Entity';
    }

    const parentNode = parent || this._selectedNode$.value!;

    const newNode = this.nodeFactory.createNode(newNodeName, this._nodeTree$.value.root);
    this.newNodes.add(newNode);

    const nodeAbove = this.getNodeAbove(newNode.order, parentNode)!;
    const bottomNode = nodeAbove.next;

    nodeAbove.next = newNode;
    newNode.next = bottomNode;

    newNode.level = parentNode.level + 1;
    newNode.parent = parentNode;

    // The default operator belongs to the new node; selecting a node never writes to it
    if (newNodeName === QueryNodeData.Condition.NodeName) {
      newNode.setAttribute(ConditionAttributeData.Operator, FilterStaticData.DefaultOperator);
    }

    // Dataverse rejects a link inside a filter without one of these types
    if (newNodeName === QueryNodeData.Link.NodeName && parentNode.tagName === QueryNodeData.Filter.TagName) {
      newNode.setAttribute(LinkAttributeData.Type, DEFAULT_FILTER_LINK_TYPE);
    }

    if (parent) {
      this.expandNode(parentNode);
    } else {
      this.expandNode(parentNode)
    }

    this.selectedNode$ = newNode;

    // Explicitly emit from nodeTree$ to ensure validation is triggered
    this._nodeTree$.next(this._nodeTree$.value);

    this._treeChanged$.next();

    if (newNodeName === QueryNodeData.Filter.NodeName) {
      const conditionNode = this.addNode(QueryNodeData.Condition.NodeName);
      this.selectedNode$ = conditionNode;
    }

    return newNode;
  }

  /**
   * Puts a new link-entity between a link-entity and its parent. The node keeps its children, attributes and
   * place in the selection: only its level (and the levels under it) and its parent change. The new link
   * takes the place of the node among its siblings. Like addNode, it ends with one emission of the tree.
   */
  insertLinkAbove(node: QueryNode, values: [IAttributeData, string][]): QueryNode {
    if (!node.parent) {
      throw new Error('Node has no parent.');
    }

    const link = this.nodeFactory.createNode(QueryNodeData.Link.NodeName, this._nodeTree$.value.root);
    for (const [attributeData, value] of values) {
      link.setAttribute(attributeData, value);
    }

    const above = this.getPreviousNode(node);
    above.next = link;
    link.next = node;

    link.level = node.level;
    link.parent = node.parent;
    link.visible = node.visible;
    link.expandable = true;
    link.isExpanded = true;

    const level = node.level;
    for (let current: QueryNode | null | undefined = node; current && (current === node || current.level > level); current = current.next) {
      current.level++;
    }

    // After the list is in place: whoever follows the parent of the node sees the final tree
    node.parent = link;

    this._nodeTree$.next(this._nodeTree$.value);
    this._treeChanged$.next();

    return link;
  }

  /**
   * Turns a node and its subtree off or on. A turned-off node stays in the tree but is not part of the query: it is
   * written as a comment, sent nowhere, and its errors do not keep the query from running. Like addNode, ends with one
   * emission of the tree. The fetch, the entity and the values cannot be turned off.
   */
  setDisabled(node: QueryNode, disabled: boolean): void {
    if (!canBeTurnedOff(node.tagName as NodeTag) || !node.parent || !!node.disabled === disabled) {
      return;
    }

    node.disabled = disabled || undefined;

    this._nodeTree$.next(this._nodeTree$.value);
    this._treeChanged$.next();
  }

  /** Everything but the fetch, the entity and a value can be copied: a copy of those would not be a valid query. */
  canDuplicate(node: QueryNode): boolean {
    return !!node.parent && node.tagName !== QueryNodeData.Entity.TagName && node.tagName !== QueryNodeData.Value.TagName;
  }

  /**
   * Puts a copy of the node and its subtree right under the node, selects it and returns it. The copy keeps the
   * attributes (the alias too), the comments and the turned-off state, and gets new ids.
   */
  duplicateNode(node: QueryNode): QueryNode | null {
    if (!this.canDuplicate(node)) {
      return null;
    }

    const copies = this.treeBuilder.buildSubtree(withNewIds(snapshotOfNode(node)), this._nodeTree$.value.root, node.parent);
    copies[0].visible = node.visible;

    let previous = lastOfSubtree(node);
    const after = previous.next;
    for (const copy of copies) {
      previous.next = copy;
      previous = copy;
    }
    previous.next = after;

    this.selectedNode$ = copies[0];
    this._nodeTree$.next(this._nodeTree$.value);
    this._treeChanged$.next();

    return copies[0];
  }

  /** Asks the views of the tree to draw it again, after a change of what is open that is not a change of the query. */
  refresh(): void {
    this._nodeTree$.next(this._nodeTree$.value);
  }

  /** Opens every node that has children. What is open is not part of the query: no step of the history. */
  expandAll(): void {
    this.setExpansion(() => true);
  }

  /** Closes every node but the fetch and the entity, which stay open. The selection moves up to the nearest node that is still shown. */
  collapseAll(): void {
    this.setExpansion(node => !node.parent || node.tagName === QueryNodeData.Entity.TagName);
    for (let node: QueryNode | null = this._selectedNode$.value; node; node = node.parent) {
      if (node.visible) {
        this.selectedNode$ = node;
        break;
      }
    }
  }

  private setExpansion(isOpen: (node: QueryNode) => boolean): void {
    for (const node of this._nodeTree$.value) {
      node.expandable = !!node.next && node.next.level > node.level;
      if (node.expandable) {
        node.isExpanded = isOpen(node);
      }
      node.visible = !node.parent || (node.parent.isExpanded && node.parent.visible);
    }
    this.refresh();
  }

  /** The neighbour the node would swap places with: the previous or next sibling of the same type. */
  moveTarget(node: QueryNode, offset: -1 | 1): QueryNode | null {
    if (!node.parent) {
      return null;
    }

    const sameType = childrenOf(node.parent).filter(sibling => sibling.tagName === node.tagName);
    return sameType[sameType.indexOf(node) + offset] ?? null;
  }

  /**
   * Moves the node, with its subtree, one place up or down among the siblings of its type. The order of the
   * siblings is the order in the XML, so for attributes it is the order of the result columns.
   */
  moveNode(node: QueryNode, offset: -1 | 1): boolean {
    const target = this.moveTarget(node, offset);
    if (!target) {
      return false;
    }

    const [first, second] = offset < 0 ? [target, node] : [node, target];
    const firstEnd = lastOfSubtree(first);
    if (firstEnd.next !== second) {
      return false;
    }

    const before = this.getPreviousNode(first);
    const secondEnd = lastOfSubtree(second);
    const after = secondEnd.next;
    before.next = second;
    secondEnd.next = first;
    firstEnd.next = after;

    this._nodeTree$.next(this._nodeTree$.value);
    this._treeChanged$.next();

    return true;
  }

  /** True from the creation of the node by addNode until its form is first closed. */
  isNewNode(node: QueryNode): boolean {
    return this.newNodes.has(node);
  }

  /** The node is new again (a query that was just reset): its form does not show missing values yet. */
  markNew(node: QueryNode): void {
    this.newNodes.add(node);
  }

  /** The form of the node was closed: it is a node like any other from now on. */
  releaseNewNode(node: QueryNode): void {
    this.newNodes.delete(node);
  }

  addValueNode(parentConditionNode: QueryNode, value: string = ''): QueryNode {
    return this.addValueNodes(parentConditionNode, [value])[0];
  }

  /** Adds a value node per value under the condition. One emission for the whole batch. */
  addValueNodes(parentConditionNode: QueryNode, values: string[]): QueryNode[] {
    if (values.length === 0) {
      return [];
    }

    const valueNodes = values.map(value => {
      const valueNode = this.nodeFactory.createNode(QueryNodeData.Value.NodeName, this._nodeTree$.value.root);

      const nodeAbove = this.getNodeAbove(valueNode.order, parentConditionNode)!;
      const bottomNode = nodeAbove.next;

      nodeAbove.next = valueNode;
      valueNode.next = bottomNode;

      valueNode.level = parentConditionNode.level + 1;
      valueNode.parent = parentConditionNode;

      if (value) {
        valueNode.addAttribute(this.nodeFactory.createAttribute(valueNode, ValueAttributeData.InnerText.EditorName, value));
      }

      return valueNode;
    });

    this.expandNode(parentConditionNode);

    this._nodeTree$.next(this._nodeTree$.value);
    this._treeChanged$.next();

    return valueNodes;
  }

  getNodeAbove(newNodeOrder: number, parentNode: QueryNode | null): QueryNode | null {
    if (!parentNode) {
      console.error("getNodeAbove called with null/undefined parentNode");
      return null;
    }

    let current = parentNode;
    const newNodeLevel = current.level + 1;

    try {
      while (current) {
        if (!current.next) { break }
        if (current.next.order > newNodeOrder && current.next.level === newNodeLevel) { break }
        if (current.next.level <= parentNode.level) { break }
        current = current.next;
      }
      return current;
    } catch (error) {
      console.error("Error in getNodeAbove:", error);
      console.error("parentNode:", parentNode);
      console.error("newNodeOrder:", newNodeOrder);

      return parentNode;
    }
  }

  removeNode(node: QueryNode) {
    this.removeNodes([node]);
  }

  /** Removes the nodes with their subtrees. One emission for the whole batch. */
  removeNodes(nodes: QueryNode[]) {
    // A node under another node of the batch goes with that one
    const toRemove = nodes.filter(node => !nodes.some(other => other !== node && this.isAncestor(other, node)));

    for (const node of toRemove) {
      if (!node.parent) {
        throw new Error('Node has no parent.');
      }

      const previousNode = this.getPreviousNode(node);
      const nextNode = this.getNextNodeWithTheSameLevel(node);

      if (!previousNode) {
        throw new Error('Previous node not found.');
      }

      const removesSelection = this.isSelectedOrItsAncestor(node);
      const selectionAfter = removesSelection ? this.previousSiblingOrParent(node) : null;

      this.cleanupNodeAndChildren(node);

      previousNode.next = nextNode;

      if (nextNode) {
        previousNode.expandable = previousNode.level < nextNode.level;
      } else {
        previousNode.expandable = false;
      }

      // Removing another node (from the tree) leaves the user on the node they are editing
      if (removesSelection) {
        this._selectedNode$.next(selectionAfter!);
      }
    }

    if (toRemove.length === 0) {
      return;
    }

    // Explicitly emit from nodeTree$ to ensure validation is updated after node removal
    this._nodeTree$.next(this._nodeTree$.value);

    this._treeChanged$.next();
  }

  /** A node that is visible whenever the removed one is: its parent is expanded and visible too. */
  private previousSiblingOrParent(node: QueryNode): QueryNode | null {
    const siblings = childrenOf(node.parent!);
    return siblings[siblings.indexOf(node) - 1] ?? node.parent;
  }

  private isAncestor(ancestor: QueryNode, node: QueryNode): boolean {
    for (let current = node.parent; current; current = current.parent) {
      if (current === ancestor) {
        return true;
      }
    }

    return false;
  }

  private isSelectedOrItsAncestor(node: QueryNode): boolean {
    let current: QueryNode | null = this._selectedNode$.value;

    while (current && current !== node) {
      current = current.parent;
    }

    return current === node;
  }

  expandNode(node: QueryNode) {
    node.expandable = true
    if (!node.isExpanded) {
      this.toggleNode(node)
    }
  }

  toggleNode(node: QueryNode) {
    if (!node.expandable) { return; }

    node.isExpanded = !node.isExpanded;

    const parent = node;
    let nextNestedChild = node.next;

    while (nextNestedChild && nextNestedChild.level > parent.level) {
      if (!parent.isExpanded) {
        nextNestedChild.visible = false;
      } else {
        nextNestedChild.visible = nextNestedChild.parent!.isExpanded && nextNestedChild.parent!.visible;
      }
      nextNestedChild = nextNestedChild.next;
    }

    const selected = this._selectedNode$.value;
    if (!node.isExpanded && selected && this.isAncestor(node, selected)) {
      this.selectedNode$ = node;
    }
  }

  private getNextNodeWithTheSameLevel(node: QueryNode): QueryNode | null | undefined {
    let nextNode = node.next;

    while (nextNode && nextNode.level > node.level) {
      nextNode = nextNode.next;
    }

    return nextNode;
  }

  private getPreviousNode(node: QueryNode): QueryNode {
    const parent = node.parent;

    let previousNode = parent!;

    while (previousNode.next !== node) {
      previousNode = previousNode.next!;
    }

    return previousNode;
  }

  /**
   * Replaces the whole tree in one step (used by Parse). The new tree must be fully built and detached:
   * one nodeTree$ emission, the node at the path of the selected node becomes the selected node (the nearest
   * ancestor when the path breaks off), then the old tree is released. `selected` names the node to select instead.
   * treeChanged$ is not emitted; the caller renders the XML itself.
   */
  replaceNodeTree(newTree: QueryNodeTree, selected?: QueryNode) {
    const oldTree = this._nodeTree$.value;

    const selectedPath = this._selectedNode$.value ? selectionPathOf(this._selectedNode$.value) : [];

    newTree.root.onTreeChanged = () => this._treeChanged$.next();

    this._nodeTree$.next(newTree);
    this._selectedNode$.next(selected ?? findNodeByPath(newTree.root, selectedPath));

    if (oldTree && oldTree !== newTree) {
      if (oldTree.root) {
        oldTree.root.onTreeChanged = null;
      }

      oldTree.destroyed$.next();
      oldTree.destroyed$.complete();

      for (const node of [...oldTree]) {
        node.dispose();
      }
    }
  }

  /**
   * Names the list of an attribute or order node should not offer: the ones its neighbours already use.
   * Empty unless the setting is Hide; attributes of an aggregate query are never filtered, because one column
   * under several aliases is normal there.
   */
  hiddenSuggestions$(node: QueryNode): Observable<ReadonlySet<string>> {
    const none: ReadonlySet<string> = new Set<string>();

    return merge(this._nodeTree$, this._treeChanged$, this.duplicateAttributes.mode$).pipe(
      startWith(null),
      map(() => {
        const root = this._nodeTree$.value?.root;
        if (this.duplicateAttributes.mode !== 'hide' || !root) return none;
        if (node.tagName === QueryNodeData.Attribute.TagName && isAggregateQuery(root)) return none;
        return usedSiblingNames(node, root);
      })
    );
  }

  /** What the result columns are mapped from, read from the current tree. */
  getColumnPlan(): ColumnPlan {
    return buildColumnPlan(this._nodeTree$.value.root);
  }

  private cleanupNodeAndChildren(node: QueryNode): void {
    if (!node) return;

    // Dispose the node and its whole subtree (all following nodes with a deeper level)
    let current = node.next;
    node.dispose();

    while (current && current.level > node.level) {
      const next = current.next;
      current.dispose();
      current = next;
    }
  }
}

function lastOfSubtree(node: QueryNode): QueryNode {
  let last = node;
  while (last.next && last.next.level > node.level) {
    last = last.next;
  }
  return last;
}

function linkEntityNodes(root: QueryNode): QueryNode[] {
  const nodes: QueryNode[] = [];
  for (const node of activeDescendants(root)) {
    if (node.tagName === QueryNodeData.Link.TagName) nodes.push(node);
  }
  return nodes;
}

function mergeWarnings(first: QueryWarnings, second: QueryWarnings): QueryWarnings {
  if (!second.size) return first;
  const merged = new Map(first);
  second.forEach((messages, node) => merged.set(node, [...(merged.get(node) ?? []), ...messages]));
  return merged;
}
