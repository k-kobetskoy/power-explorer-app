// PER-236 prototype. New to old: brings the old linked list to a computed tree, keeping its QueryNode objects.
// Uses only public members: getNodeTree() is the subject itself, and root.onTreeChanged is what feeds treeChanged$.
import { NODE_TYPES } from '../models/node-types';
import { QueryNode } from '../models/query-node';
import { NodeFactoryService } from '../services/attribute-services/node-factory.service';
import { NodeTreeService } from '../services/node-tree.service';
import { ModelNode, indexOf } from './tree';

export interface PatchReport {
  created: number;
  removed: number;
  /** Nodes added, removed, moved or turned off or on. */
  structural: boolean;
  /** Writes to the tree that came from somebody else while the patcher ran. */
  foreignWrites: number;
}

export interface PatchOptions {
  /** 'structural': one nodeTree$ emission only when the shape changed. */
  emitNodeTree?: 'always' | 'structural';
  /** False: no final treeChanged$. Only to time the writes alone. */
  emitTreeChanged?: boolean;
}

interface Placed {
  model: ModelNode;
  node: QueryNode;
  parent: QueryNode | null;
  level: number;
  isNew: boolean;
}

export function patchTree(
  services: { nodeTree: NodeTreeService; factory: NodeFactoryService },
  previous: ModelNode,
  next: ModelNode,
  { emitNodeTree = 'structural', emitTreeChanged = true }: PatchOptions = {}
): PatchReport {
  const report: PatchReport = { created: 0, removed: 0, structural: false, foreignWrites: 0 };
  if (previous === next) return report;

  const tree = services.nodeTree.getNodeTree().value;
  const root = tree.root;
  const old = new Map<string, QueryNode>();
  for (let node: QueryNode | null | undefined = root; node; node = node.next) old.set(node.id, node);

  const notify = root.onTreeChanged;
  let notifications = 0;
  let ownNotifications = 0;
  root.onTreeChanged = () => notifications++;

  const placed: Placed[] = [];
  const place = (model: ModelNode, parent: QueryNode | null, level: number) => {
    let node = old.get(model.id);
    const isNew = !node;
    if (!node) {
      node = services.factory.createNode(NODE_TYPES[model.tag].label, root);
      node.id = model.id;
      node.level = level;
      node.parent = parent;
      for (const attribute of model.attributes) {
        node.addAttribute(services.factory.createAttribute(node, attribute.name, attribute.value));
        ownNotifications++;
      }
      report.created++;
    }
    old.delete(model.id);
    placed.push({ model, node, parent, level, isNew });
    for (const child of model.children) place(child, node, level + 1);
  };
  place(next, null, 0);
  report.removed = old.size;
  report.structural = report.created > 0 || report.removed > 0;

  // The whole list first: whoever follows a parent or an attribute must see the final shape
  for (let i = 0; i < placed.length; i++) {
    const { node, model, level } = placed[i];
    const following = placed[i + 1]?.node ?? null;
    if ((node.next ?? null) !== following || node.level !== level || !!node.disabled !== !!model.disabled) report.structural = true;
    node.next = following;
    node.level = level;
  }
  for (const { node, model, parent } of placed) {
    node.parent = parent;
    node.disabled = model.disabled;
    node.comments = model.comments;
    node.expandable = model.children.length > 0;
    node.visible = !parent || (parent.isExpanded && parent.visible);
  }

  const before = indexOf(previous).byId;
  for (const { node, model, isNew } of placed) {
    if (isNew || before.get(model.id) === model) continue;
    const wanted = new Map(model.attributes.map(attribute => [attribute.name, attribute.value]));
    for (const attribute of node.attributes$.value) {
      if (!wanted.has(attribute.editorName)) {
        node.removeAttribute(attribute.editorName);
        ownNotifications++;
      }
    }
    for (const [name, value] of wanted) {
      const attribute = node.findAttribute(name);
      if (!attribute) {
        node.addAttribute(services.factory.createAttribute(node, name, value));
        ownNotifications++;
      } else if (attribute.value$.value !== value) {
        attribute.value$.next(value);
      }
    }
  }

  old.forEach(node => node.dispose());
  root.onTreeChanged = notify;
  report.foreignWrites = notifications - ownNotifications;

  if (emitNodeTree === 'always' || report.structural) services.nodeTree.getNodeTree().next(tree);
  if (emitTreeChanged) notify?.();

  return report;
}
