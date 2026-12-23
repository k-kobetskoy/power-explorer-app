// TreePanelComponent - Added to fix component declaration issue
import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, Injector, OnInit, ViewEncapsulation, afterNextRender, inject, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Observable, map } from 'rxjs';

import { QueryNodeTree } from 'src/app/components/query-builder/models/query-node-tree';
import { NodeTreeService } from '../services/node-tree.service';
import { QueryNode } from '../models/query-node';
import { QueryWarnings } from '../services/query-warnings';
import { QueryChecks, QueryChecksService } from '../services/query-checks.service';
import { CommonModule } from '@angular/common';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { STATUS_ICONS } from '../../shared/status-icons';
import { UnparsedEditsService } from '../services/unparsed-edits.service';
import { canAddSiblingNode } from '../control-panel/query-forms/helpers/condition-operator';
import { HlmTooltip } from '@spartan-ng/helm/tooltip';
import { lucideArrowDown, lucideArrowUp, lucideCopyPlus, lucideEllipsis, lucideEye, lucideEyeOff, lucideListPlus, lucideX } from '@ng-icons/lucide';
import { CdkContextMenuTrigger } from '@angular/cdk/menu';
import { HlmDropdownMenuImports } from '@spartan-ng/helm/dropdown-menu';
import { BuilderUiEventsService } from '../services/builder-ui-events.service';
import { childrenOf } from '../services/selection-path';
import { keysLabel, isMacPlatform, tooltipWithKeys } from '../services/shortcuts/shortcut-table';
import { ShortcutKeysService } from '../services/shortcuts/shortcut-keys.service';
import { BuilderCommandsService } from '../services/builder-commands.service';
import { isOff } from '../models/active-nodes';
import { NodeTag, canBeTurnedOff } from '../models/node-types';
import { BuilderStripComponent } from '../builder-strip/builder-strip.component';
// Lucide icon names, registered in app.module.ts
const NODE_ICONS: Record<string, string> = {
  'entity': 'lucideBox',
  'attribute': 'lucideDot',
  'filter': 'lucideFunnel',
  'condition': 'lucideSettings2',
  'link-entity': 'lucideLink2',
  'order': 'lucideArrowUpDown',
}

@Component({
    selector: 'app-tree-panel',
    templateUrl: './tree-panel.component.html',
    styleUrls: ['./tree-panel.component.css'],
    encapsulation: ViewEncapsulation.None,
    changeDetection: ChangeDetectionStrategy.OnPush,
    providers: [provideIcons(STATUS_ICONS), provideIcons({ lucideArrowDown, lucideArrowUp, lucideCopyPlus, lucideEllipsis, lucideEye, lucideEyeOff, lucideListPlus, lucideX })],
    imports: [
    HlmTooltip,
        BuilderStripComponent,
        CdkContextMenuTrigger,
        HlmDropdownMenuImports,
        NgIcon,
        CommonModule,
    ]
})
export class TreePanelComponent implements OnInit {

dataSource$: Observable<QueryNodeTree>
selectedNode$: Observable<QueryNode>
warnings$: Observable<QueryWarnings>
checks$: Observable<QueryChecks>

private readonly unparsedEdits = inject(UnparsedEditsService)
private readonly commands = inject(BuilderCommandsService)
private readonly destroyRef = inject(DestroyRef)
private readonly treeElement = viewChild<ElementRef<HTMLElement>>('tree')
private readonly uiEvents = inject(BuilderUiEventsService)
private readonly injector = inject(Injector)
private readonly checks = inject(QueryChecksService)

/** The node whose row menu is open: its row keeps the action buttons. */
menuNode: QueryNode | null = null

private readonly shortcutKeys = inject(ShortcutKeysService)
/** The first key of the command as the user has it now, or nothing when the command has none. */
readonly keyHint = (id: string) => { const keys = this.shortcutKeys.keysOf(id)[0]; return keys ? keysLabel(keys, isMacPlatform()) : '' }
readonly deleteTooltip$ = this.shortcutKeys.keys$('delete-node').pipe(map(keys => tooltipWithKeys('Delete node', keys)))

constructor(
  private nodeTreeProcessor: NodeTreeService) { }

ngOnInit() {
  // After a Parse the form that had the focus is gone
  this.unparsedEdits.focusTree$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.treeElement()?.nativeElement.focus())

  // The row menu opens from the keyboard (Shift+F10) at the selected row, as a right click would
  this.uiEvents.rowMenu$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.openMenuOfSelectedRow())

  // A node chosen from the keyboard can be out of sight
  this.nodeTreeProcessor.selectedNode$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() =>
    afterNextRender(() => this.treeElement()?.nativeElement.querySelector('.tree-row.selected')?.scrollIntoView({ block: 'nearest' }), { injector: this.injector }))

  this.dataSource$ = this.nodeTreeProcessor.getNodeTree()
  this.selectedNode$ = this.nodeTreeProcessor.selectedNode$
  this.warnings$ = this.checks.warnings$
  this.checks$ = this.checks.checks$
}

selectNode(node: QueryNode) {
  this.nodeTreeProcessor.selectedNode$ = node
}

toggleNode(node: QueryNode) {
  this.nodeTreeProcessor.toggleNode(node)
}

// Re-read with the warnings, which are emitted on every change of the tree, so a changed operator updates the row
canAddSibling(node: QueryNode): boolean {
  return canAddSiblingNode(node)
}

// Adds an empty node of the same type, not a copy
addSiblingNode(node: QueryNode) {
  this.commands.addNode(node.nodeName, node.parent)
}

canDuplicate(node: QueryNode): boolean {
  return this.nodeTreeProcessor.canDuplicate(node)
}

duplicate(node: QueryNode) {
  this.commands.duplicate(node)
}

canMove(node: QueryNode, offset: -1 | 1): boolean {
  return this.commands.canMove(node, offset)
}

move(node: QueryNode, offset: -1 | 1) {
  this.commands.move(node, offset)
}

// The right click selects the row it is on, then the menu opens for it
onContextMenu(node: QueryNode) {
  this.selectNode(node)
}

// The ⋯ button opens the menu that the right click opens, below the button
openRowMenu(node: QueryNode, event: MouseEvent) {
  this.selectNode(node)
  const button = event.currentTarget as HTMLElement
  const box = button.getBoundingClientRect()
  button.closest('.tree-row')?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: box.left, clientY: box.bottom }))
}

// Back to the tree: the menu returns the focus to the row, which cannot take it
onMenuClosed() {
  this.menuNode = null
  this.treeElement()?.nativeElement.focus()
}

private openMenuOfSelectedRow() {
  const tree = this.treeElement()?.nativeElement
  const row = tree?.querySelector<HTMLElement>('.tree-row.selected')
  if (!row) return
  const box = row.getBoundingClientRect()
  row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: box.left + 32, clientY: box.bottom }))
}

// aria-level starts at 1; the fetch root is the first level
ariaLevel(node: QueryNode): number {
  return node.level + 1
}

position(node: QueryNode): { size: number; index: number } {
  const siblings = node.parent ? childrenOf(node.parent) : [node]
  return { size: siblings.length, index: siblings.indexOf(node) + 1 }
}

removeNode(node: QueryNode) {
  this.unparsedEdits.run(() => this.nodeTreeProcessor.removeNode(node))
}

// The node is turned off, or under one that is
isOff(node: QueryNode): boolean {
  return isOff(node)
}

canTurnOff(node: QueryNode): boolean {
  return canBeTurnedOff(node.tagName as NodeTag)
}

toggleOff(node: QueryNode) {
  this.commands.toggleOff(node)
}

// Types the untyped context of the row template
asNode(node: QueryNode): QueryNode {
  return node
}

// Icon of the node type; the root and the values have none
getNodeIcon(node: QueryNode): string | undefined {
  return NODE_ICONS[node.tagName]
}
}
