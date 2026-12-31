import { Injectable, inject } from '@angular/core';
import { HlmDialogService } from '@spartan-ng/helm/dialog';
import { COLUMN_PICKER_DIALOG, ColumnPickerData, ColumnPickerDialogComponent } from '../control-panel/query-forms/column-picker/column-picker-dialog.component';
import { nodeOf } from '../core/command';
import { addNode, duplicateNode, moveNode, removeNode, setDisabled } from '../core/structure-commands';
import { canDuplicate, moveTarget } from '../core/tree-operations';
import { TreeStep, collapseAll, expandAll, navigate, reveal, select, toggleExpanded } from '../core/view-commands';
import { findNodeTypeByLabel } from '../models/node-types';
import { QueryStore } from '../store/query-store';
import { UnparsedEditsService } from './unparsed-edits.service';
import { BuilderUiEventsService } from './builder-ui-events.service';

/**
 * What the user can do to the query as a whole, with nodes named by id. Each is a command of the store, which asks
 * first when a change would wipe text that was not parsed. The buttons and the shortcut table call these and nothing else.
 */
@Injectable()
export class BuilderCommandsService {
  private readonly store = inject(QueryStore);
  private readonly unparsedEdits = inject(UnparsedEditsService);
  private readonly uiEvents = inject(BuilderUiEventsService);
  private readonly dialog = inject(HlmDialogService);

  get canUndo(): boolean {
    return this.store.canUndo;
  }

  get canRedo(): boolean {
    return this.store.canRedo;
  }

  undo(): void {
    this.applyTypedText();
    this.store.undo();
  }

  redo(): void {
    this.applyTypedText();
    this.store.redo();
  }

  reset(): void {
    this.applyTypedText();
    this.store.reset();
  }

  /**
   * Takes the focus out of a field of the form, so that the field applies its text.
   * Returns the field, for the focus to go back to when the action does nothing.
   */
  leaveFormField(): HTMLElement | null {
    const active = document.activeElement;
    const isField = active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement || (active instanceof HTMLElement && active.isContentEditable);
    const field = isField && active.closest('app-control-panel') ? active : null;
    field?.blur();
    return field;
  }

  // With unparsed edits these ask first, and the form has no typed text then: the focus stays for "Cancel"
  private applyTypedText(): void {
    if (!this.unparsedEdits.hasEdits) {
      this.leaveFormField();
    }
  }

  /**
   * Adds an empty node under the parent (the selected node when there is none) and puts the focus on the first empty field
   * of its form. Every button that adds a node goes through here.
   */
  addNode(nodeName: string, parentId?: string): void {
    const parent = parentId ?? this.store.state.selectedId;
    this.store.dispatch(addNode(parent, findNodeTypeByLabel(nodeName)!.tag), { after: () => this.uiEvents.requestFormFocus('first-empty') });
  }

  /**
   * Opens the column picker of an entity or a link-entity. Unparsed edits are asked about before it opens, so that
   * no question comes on top of it and its ticks are not lost.
   */
  chooseColumns(entityId: string): void {
    this.unparsedEdits.run(() => this.dialog.open<void, ColumnPickerData>(ColumnPickerDialogComponent, {
      ...COLUMN_PICKER_DIALOG,
      context: { entityId }
    }));
  }

  /** Puts a copy of the node and its subtree right under it, selects the copy and puts the focus on the tree. False when the node cannot be copied. */
  duplicate(id: string): boolean {
    if (!canDuplicate(this.store.state.tree, id)) return false;
    this.store.dispatch(duplicateNode(id), { after: () => this.unparsedEdits.focusTree$.next() });
    return true;
  }

  move(id: string, offset: -1 | 1): boolean {
    if (!moveTarget(this.store.state.tree, id, offset)) return false;
    this.store.dispatch(moveNode(id, offset));
    return true;
  }

  /** Removes the node. `select`: the sibling a removed selection goes to; the delete buttons take the one before, the Delete key the one after. */
  remove(id: string, select: 'previous' | 'next' = 'previous'): void {
    this.store.dispatch(removeNode(id, { select }));
  }

  /** Turns the node off, or on when it is off. */
  toggleOff(id: string): void {
    this.store.dispatch(setDisabled(id, !nodeOf(this.store.state, id)?.disabled));
  }

  select(id: string): void {
    this.store.dispatch(select(id));
  }

  reveal(id: string): void {
    this.store.dispatch(reveal(id));
  }

  toggleExpanded(id: string): void {
    this.store.dispatch(toggleExpanded(id));
  }

  expandAll(): void {
    this.store.dispatch(expandAll());
  }

  collapseAll(): void {
    this.store.dispatch(collapseAll());
  }

  /** The keys of the tree move the selection; the selected node is the one the tree keyboard works on. */
  navigate(step: TreeStep): void {
    this.store.dispatch(navigate(step));
  }
}
