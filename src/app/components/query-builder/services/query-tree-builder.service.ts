import { Injectable, inject } from '@angular/core';
import { QueryNode } from '../models/query-node';
import { QueryNodeTree } from '../models/query-node-tree';
import { NodeSnapshot } from '../models/query-snapshot';
import { findNodeTypeByLabel } from '../models/node-types';
import { NodeFactoryService } from './attribute-services/node-factory.service';

/**
 * Builds a query tree from a snapshot, detached from the UI: no nodeTree$ emission, no selection change, no events.
 * Parse, Undo, Redo, Reset and Duplicate all build their trees here. Children are stably sorted by node order,
 * which is the order NodeTreeService.getNodeAbove gives when nodes are added one by one in document order.
 */
@Injectable({ providedIn: 'root' })
export class QueryTreeBuilderService {
  private readonly nodeFactory = inject(NodeFactoryService);

  build(snapshot: NodeSnapshot): QueryNodeTree {
    const tree = new QueryNodeTree();
    const root = this.createNode(snapshot, null, null);
    tree.root = root;

    let last = root;

    const appendChildren = (parentNode: QueryNode, parentSnapshot: NodeSnapshot) => {
      for (const child of sortedByOrder(parentSnapshot.children)) {
        const node = this.createNode(child, root, parentNode);
        parentNode.expandable = true;

        last.next = node;
        last = node;

        appendChildren(node, child);
      }
    };

    appendChildren(root, snapshot);

    return tree;
  }

  /** A subtree on its own, hung under no parent: what a duplicate is put into the tree from. */
  buildSubtree(snapshot: NodeSnapshot, rootNode: QueryNode, parent: QueryNode | null): QueryNode[] {
    const nodes: QueryNode[] = [];

    const append = (current: NodeSnapshot, currentParent: QueryNode | null) => {
      const node = this.createNode(current, rootNode, currentParent);
      nodes.push(node);

      for (const child of sortedByOrder(current.children)) {
        append(child, node);
      }

      node.expandable = current.children.length > 0;
    };

    append(snapshot, parent);

    return nodes;
  }

  private createNode(snapshot: NodeSnapshot, rootNode: QueryNode | null, parent: QueryNode | null): QueryNode {
    const node = this.nodeFactory.createNode(snapshot.nodeName, rootNode);

    node.id = snapshot.id;
    node.disabled = snapshot.disabled || undefined;
    node.isExpanded = snapshot.isExpanded;
    node.comments = snapshot.comments && { before: [...snapshot.comments.before], after: [...snapshot.comments.after], inside: [...snapshot.comments.inside] };

    if (parent) {
      node.level = parent.level + 1;
      node.parent = parent;
      node.visible = parent.visible && parent.isExpanded;
    }

    for (const attribute of snapshot.attributes) {
      node.addAttribute(this.nodeFactory.createAttribute(node, attribute.name, attribute.value));
    }

    return node;
  }
}

function sortedByOrder(children: NodeSnapshot[]): NodeSnapshot[] {
  return [...children].sort((a, b) => (findNodeTypeByLabel(a.nodeName)?.order ?? 0) - (findNodeTypeByLabel(b.nodeName)?.order ?? 0));
}
