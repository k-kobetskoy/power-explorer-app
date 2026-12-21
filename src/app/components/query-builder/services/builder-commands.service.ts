import { Injectable, Injector, inject } from '@angular/core';
import { NodeTreeService } from './node-tree.service';
import { QueryNode } from '../models/query-node';
import { QueryHistoryService } from './query-history.service';
import { UnparsedEditsService } from './unparsed-edits.service';
import { BuilderUiEventsService } from './builder-ui-events.service';
import { childrenOf } from './selection-path';

/**
 * What the user can do to the query as a whole. Every command that changes the query goes through
 * UnparsedEditsService.run, because it redraws the editor and would wipe text that was not parsed.
 * The buttons and the shortcut table call these and nothing else.
 */
@Injectable({ providedIn: 'root' })
export class BuilderCommandsService {
  private readonly injector = inject(Injector);
  private readonly unparsedEdits = inject(UnparsedEditsService);
  private readonly nodeTree = inject(NodeTreeService);
  private readonly uiEvents = inject(BuilderUiEventsService);

  // Looked up on first use: the history starts recording when the strip or a shortcut asks for it, so a form that only
  // turns a node off does not start it (and the renderer it needs) in code that never shows the strip
  private get history(): QueryHistoryService {
    return this.injector.get(QueryHistoryService);
  }

  get canUndo$() {
    return this.history.canUndo$;
  }

  get canRedo$() {
    return this.history.canRedo$;
  }

  get canUndo(): boolean {
    return this.history.canUndo;
  }

  get canRedo(): boolean {
    return this.history.canRedo;
  }

  undo(): void {
    this.unparsedEdits.run(() => this.history.undo());
  }

  redo(): void {
    this.unparsedEdits.run(() => this.history.redo());
  }

  reset(): void {
    this.unparsedEdits.run(() => this.history.reset());
  }

  /**
   * Adds an empty node under the parent (the selected node when there is none) and puts the focus on the first empty field
   * of its form. Every button that adds a node goes through here.
   */
  addNode(nodeName: string, parent: QueryNode | null = null): void {
    this.unparsedEdits.run(() => {
      this.nodeTree.addNode(nodeName, parent);
      this.uiEvents.requestFormFocus('first-empty');
    });
  }

  /** Puts a copy of the node and its subtree right under it, selects the copy and puts the focus on the tree. False when the node cannot be copied. */
  duplicate(node: QueryNode): boolean {
    if (!this.nodeTree.canDuplicate(node)) return false;
    this.unparsedEdits.run(() => {
      this.nodeTree.duplicateNode(node);
      this.unparsedEdits.focusTree$.next();
    });
    return true;
  }

  canMove(node: QueryNode, offset: -1 | 1): boolean {
    return !!this.nodeTree.moveTarget(node, offset);
  }

  move(node: QueryNode, offset: -1 | 1): boolean {
    if (!this.canMove(node, offset)) return false;
    this.unparsedEdits.run(() => this.nodeTree.moveNode(node, offset));
    return true;
  }

  /** Removes the node. The selection goes to the next sibling, then the previous one, then the parent. */
  remove(node: QueryNode): void {
    const siblings = node.parent ? childrenOf(node.parent) : [];
    const index = siblings.indexOf(node);
    const successor = siblings[index + 1] ?? siblings[index - 1] ?? node.parent;
    this.unparsedEdits.run(() => {
      const hadSelection = this.nodeTree.selectedNode === node;
      this.nodeTree.removeNode(node);
      if (hadSelection && successor) {
        this.nodeTree.selectedNode$ = successor;
      }
    });
  }

  expandAll(): void {
    this.nodeTree.expandAll();
  }

  collapseAll(): void {
    this.nodeTree.collapseAll();
  }

  /** The nodes the tree shows, top to bottom. */
  get visibleNodes(): QueryNode[] {
    return [...this.nodeTree.getNodeTree().value].filter(node => node.visible);
  }

  /** The keys of the tree move the selection; the selected node is the one the tree keyboard works on. */
  navigate(step: 'next' | 'previous' | 'first' | 'last' | 'right' | 'left'): void {
    const nodes = this.visibleNodes;
    const current = this.nodeTree.selectedNode;
    const index = nodes.indexOf(current);
    const select = (node: QueryNode | undefined) => {
      if (node) this.nodeTree.selectedNode$ = node;
    };

    switch (step) {
      case 'next': return select(nodes[index + 1]);
      case 'previous': return select(nodes[Math.max(index - 1, 0)]);
      case 'first': return select(nodes[0]);
      case 'last': return select(nodes[nodes.length - 1]);
      case 'right':
        if (current.expandable && !current.isExpanded) this.toggleExpansion(current);
        else if (current.expandable) select(childrenOf(current)[0]);
        return;
      case 'left':
        if (current.expandable && current.isExpanded && current.parent) this.toggleExpansion(current);
        else select(current.parent ?? undefined);
        return;
    }
  }

  // The arrow keys open and close a node without a click, so the tree is asked to draw itself
  private toggleExpansion(node: QueryNode): void {
    this.nodeTree.toggleNode(node);
    this.nodeTree.refresh();
  }

  /** Turns the node off, or on when it is off. */
  toggleOff(node: QueryNode): void {
    this.unparsedEdits.run(() => this.nodeTree.setDisabled(node, !node.disabled));
  }
}
