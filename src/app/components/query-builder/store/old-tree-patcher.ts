import { Injectable, InjectionToken, inject, isDevMode } from '@angular/core';
import { BuilderState } from '../core/command';
import { ModelAttribute, ModelNode } from '../core/model-node';
import { reconcile } from '../core/reconcile';
import { indexOf } from '../core/tree-index';
import { NODE_TYPES, NodeTag } from '../models/node-types';
import { NodeAttribute } from '../models/node-attribute';
import { QueryNode } from '../models/query-node';
import { NodeFactoryService } from '../services/attribute-services/node-factory.service';
import { NodeTreeService } from '../services/node-tree.service';
import { readOldTree } from './old-tree-reader';

/**
 * The node types whose forms read the new state. A command may change the attributes of the selected node only
 * for these: an old form does not follow every change from outside. NDM 3.x adds the tags.
 */
export const MIGRATED_FORM_TAGS = new InjectionToken<ReadonlySet<NodeTag>>('MIGRATED_FORM_TAGS', {
  providedIn: 'root',
  factory: () => new Set<NodeTag>(['fetch', 'entity', 'link-entity', 'attribute', 'filter', 'condition', 'order', 'value', 'all-attributes'])
});

/** After each patch, reads the old tree again and compares it with the computed one. */
export const VERIFY_PATCH = new InjectionToken<boolean>('VERIFY_PATCH', { providedIn: 'root', factory: () => isDevMode() });

/**
 * New state to old tree: brings the old `QueryNode` objects to the computed tree. A node keeps its object, so an
 * open form, its focus and its cursor stay.
 */
@Injectable({ providedIn: 'root' })
export class OldTreePatcher {
  private readonly nodeTree = inject(NodeTreeService);
  private readonly factory = inject(NodeFactoryService);
  private readonly migrated = inject(MIGRATED_FORM_TAGS);
  private readonly verify = inject(VERIFY_PATCH);

  /** Throws for a change that the old tree cannot take. Call it before anything is written. */
  check(previous: BuilderState, next: BuilderState): void {
    if (!isDevMode() || next.tree === previous.tree || next.selectedId !== previous.selectedId) return;

    const before = indexOf(previous.tree).byId.get(next.selectedId);
    const after = indexOf(next.tree).byId.get(next.selectedId);
    if (before && after && !this.migrated.has(after.tag) && !sameAttributes(before.attributes, after.attributes)) {
      throw new Error(`The command changes attributes of the selected ${after.tag} node, whose form has not moved to the store yet.`);
    }
  }

  /**
   * First the whole list, then the selection, then the events: one `nodeTree$` when the structure or what is
   * open changed, and one `treeChanged$` when the query did. `previous` must be the state the old tree has now.
   * Returns the number of writes something else made in answer to the events.
   */
  apply(previous: BuilderState, next: BuilderState, added: readonly string[] = []): number {
    const root = this.nodeTree.getNodeTree().value.root;
    const oldNodes = new Map<string, QueryNode>();
    for (let node: QueryNode | null | undefined = root; node; node = node.next) {
      oldNodes.set(node.id, node);
    }

    const list: QueryNode[] = [];
    const existing: [QueryNode, ModelNode, QueryNode | null][] = [];
    const open = (node: QueryNode) => !next.collapsedIds.has(node.id);

    const place = (model: ModelNode, parent: QueryNode | null) => {
      let node = oldNodes.get(model.id);
      if (node) {
        existing.push([node, model, parent]);
        oldNodes.delete(model.id);
      } else {
        node = this.createNode(model, root);
        node.parent = parent;
      }

      node.level = parent ? parent.level + 1 : 0;
      node.expandable = model.children.length > 0;
      node.isExpanded = open(node);
      node.visible = !parent || (parent.visible && open(parent));
      node.disabled = model.disabled;
      list.push(node);
      model.children.forEach(child => place(child, node));
    };
    place(next.tree, null);
    list.forEach((node, index) => node.next = list[index + 1] ?? null);

    const notify = root.onTreeChanged;
    let foreignWrites = 0;
    root.onTreeChanged = () => foreignWrites++;
    try {
      // Emits for a node that got another parent; the list is complete by now
      existing.forEach(([node, , parent]) => node.parent = parent);
      this.select(next, list, added);
      oldNodes.forEach(node => node.dispose());
      existing.forEach(([node, model]) => this.writeAttributes(node, model));

      const structural = next.tree !== previous.tree && !sameStructure(previous.tree, next.tree);
      if (structural || next.collapsedIds !== previous.collapsedIds) {
        this.nodeTree.refresh();
      }
      if (next.tree !== previous.tree) {
        notify?.();
      }
    } finally {
      root.onTreeChanged = notify;
    }

    if (this.verify && next.tree !== previous.tree && reconcile(next.tree, readOldTree(root).tree) !== next.tree) {
      throw new Error('The old tree differs from the computed one after the patch.');
    }

    return foreignWrites;
  }

  private select(next: BuilderState, list: QueryNode[], added: readonly string[]): void {
    added.forEach(id => this.nodeTree.markNew(list.find(node => node.id === id)!));
    this.nodeTree.selectedNode$ = list.find(node => node.id === next.selectedId)!;
  }

  private createNode(model: ModelNode, root: QueryNode): QueryNode {
    const node = this.factory.createNode(NODE_TYPES[model.tag].label, root);
    node.id = model.id;
    node.comments = model.comments && { before: [...model.comments.before], after: [...model.comments.after], inside: [...model.comments.inside] };
    // Not addAttribute: it would report a change before the node is in the tree
    node.attributes$.next(model.attributes.map(({ name, value }) => this.factory.createAttribute(node, name, value)));
    return node;
  }

  // Not setAttribute and removeAttribute: they report every write, and others would see the query half changed
  private writeAttributes(node: QueryNode, model: ModelNode): void {
    const current = node.attributes$.value;
    const wanted: NodeAttribute[] = model.attributes.map(({ name, value }) => {
      const attribute = current.find(candidate => candidate.editorName === name);
      if (!attribute) return this.factory.createAttribute(node, name, value);
      // As text: a number input holds a number, and writing its text back would look like a change to the history
      if (String(attribute.value$.value ?? '') !== value) attribute.value$.next(value);
      return attribute;
    });

    if (wanted.length !== current.length || wanted.some((attribute, index) => attribute !== current[index])) {
      current.filter(attribute => !wanted.includes(attribute)).forEach(attribute => attribute.dispose());
      node.attributes$.next(wanted);
    }
  }
}

function sameAttributes(a: readonly ModelAttribute[], b: readonly ModelAttribute[]): boolean {
  return a.length === b.length && a.every((attribute, index) => attribute.name === b[index].name && attribute.value === b[index].value);
}

/** Whether the same nodes are under the same parents, in the same order, turned on and off alike. */
function sameStructure(a: ModelNode, b: ModelNode): boolean {
  return a === b || (a.id === b.id && a.disabled === b.disabled && a.children.length === b.children.length
    && a.children.every((child, index) => sameStructure(child, b.children[index])));
}
