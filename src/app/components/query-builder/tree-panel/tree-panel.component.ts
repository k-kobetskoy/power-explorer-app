// TreePanelComponent - Added to fix component declaration issue
import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, Injector, OnInit, ViewEncapsulation, afterNextRender, inject, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Observable, combineLatest, distinctUntilChanged, map } from 'rxjs';

import { QueryWarnings } from '../core/warnings';
import { QueryChecks, QueryChecksService } from '../services/query-checks.service';
import { CommonModule } from '@angular/common';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { STATUS_ICONS } from '../../shared/status-icons';
import { UnparsedEditsService } from '../services/unparsed-edits.service';
import { HlmTooltip } from '@spartan-ng/helm/tooltip';
import { lucideArrowDown, lucideArrowUp, lucideClipboard, lucideClipboardPaste, lucideCopy, lucideCopyPlus, lucideEllipsis, lucideEye, lucideEyeOff, lucideListChecks, lucideScissors, lucideTableProperties, lucideX } from '@ng-icons/lucide';
import { CdkContextMenuTrigger, CdkMenu } from '@angular/cdk/menu';
import { HlmDropdownMenuImports } from '@spartan-ng/helm/dropdown-menu';
import { BuilderUiEventsService } from '../services/builder-ui-events.service';
import { keysLabel, isMacPlatform, tooltipWithKeys } from '../services/shortcuts/shortcut-table';
import { ShortcutKeysService } from '../services/shortcuts/shortcut-keys.service';
import { BuilderCommandsService } from '../services/builder-commands.service';
import { NodeClipboardService } from '../services/node-clipboard.service';
import { PaneIndicatorComponent } from '../pane-indicator/pane-indicator.component';
import { QueryStore } from '../store/query-store';
import { BuilderState } from '../core/command';
import { NODE_ICONS, RowMenu, TreeRow, rowMenuOf, treeRowsOf } from './tree-rows';
import { NodeLabelComponent } from './node-label.component';
import { TreeLabelsService } from '../services/tree-labels.service';
import { columnsBlockedBy } from '../control-panel/query-forms/column-picker/column-picker';
import { AttributeEntityService } from '../services/entity-services/attribute-entity.service';

@Component({
    selector: 'app-tree-panel',
    templateUrl: './tree-panel.component.html',
    styleUrls: ['./tree-row.css', './tree-panel.component.css'],
    encapsulation: ViewEncapsulation.None,
    changeDetection: ChangeDetectionStrategy.OnPush,
    providers: [provideIcons(STATUS_ICONS), provideIcons({ lucideArrowDown, lucideArrowUp, lucideClipboard, lucideClipboardPaste, lucideCopy, lucideCopyPlus, lucideEllipsis, lucideEye, lucideEyeOff, lucideListChecks, lucideScissors, lucideTableProperties, lucideX })],
    imports: [
    HlmTooltip,
        PaneIndicatorComponent,
        CdkContextMenuTrigger,
        HlmDropdownMenuImports,
        NgIcon,
        CommonModule,
        NodeLabelComponent,
    ]
})
export class TreePanelComponent implements OnInit {

rows$: Observable<TreeRow[]>
selectedId$: Observable<string>
/** The messages of a node, by its id. */
warnings$: Observable<QueryWarnings>
checks$: Observable<QueryChecks>

private readonly unparsedEdits = inject(UnparsedEditsService)
private readonly commands = inject(BuilderCommandsService)
private readonly destroyRef = inject(DestroyRef)
private readonly treeElement = viewChild<ElementRef<HTMLElement>>('tree')
private readonly uiEvents = inject(BuilderUiEventsService)
private readonly injector = inject(Injector)
private readonly queryChecks = inject(QueryChecksService)
private readonly store = inject(QueryStore)
private readonly treeLabels = inject(TreeLabelsService)
private readonly clipboard = inject(NodeClipboardService)
private readonly rowMenu = viewChild(CdkMenu)
private readonly attributeService = inject(AttributeEntityService)

/** The node whose row menu is open: its row keeps the action buttons. */
menuId: string | null = null

private readonly shortcutKeys = inject(ShortcutKeysService)
/** The first key of the command as the user has it now, or nothing when the command has none. */
readonly keyHint = (id: string) => { const keys = this.shortcutKeys.keysOf(id)[0]; return keys ? keysLabel(keys, isMacPlatform()) : '' }
readonly deleteTooltip$ = this.shortcutKeys.keys$('delete-node').pipe(map(keys => tooltipWithKeys('Delete node', keys)))
readonly menuOf: (rows: TreeRow[], id: string) => RowMenu = rowMenuOf

ngOnInit() {
  // After a Parse the form that had the focus is gone
  this.unparsedEdits.focusTree$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.treeElement()?.nativeElement.focus())

  // The row menu opens from the keyboard (Shift+F10) at the selected row, as a right click would
  this.uiEvents.rowMenu$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.openMenuOfSelectedRow())

  // A node chosen from the keyboard can be out of sight. An edit keeps the node and the query, so it does not scroll;
  // Undo can keep the node, but it replaces the query
  this.store.state$.pipe(distinctUntilChanged(sameSelection), takeUntilDestroyed(this.destroyRef)).subscribe(() =>
    afterNextRender(() => this.treeElement()?.nativeElement.querySelector('.tree-row.selected')?.scrollIntoView({ block: 'nearest' }), { injector: this.injector }))

  this.listenToClipboard()

  this.rows$ = combineLatest([this.store.state$.pipe(distinctUntilChanged(sameRows)), this.treeLabels.labeller$]).pipe(
    map(([state, labellerOf]) => treeRowsOf(state, labellerOf(state.tree))))
  this.selectedId$ = this.store.select(state => state.selectedId)
  this.warnings$ = this.queryChecks.warnings$
  this.checks$ = this.queryChecks.checks$
}

selectNode(id: string) {
  this.commands.select(id)
}

toggleNode(id: string) {
  this.commands.toggleExpanded(id)
}

// Adds an empty node of the same type, not a copy
addSiblingNode({ name, parent }: TreeRow) {
  this.commands.addNode(name, parent?.id)
}

duplicate(id: string) {
  this.commands.duplicate(id)
}

canChooseColumns(menu: RowMenu, checks: QueryChecks | null): boolean {
  return menu.canChooseColumns
    && !columnsBlockedBy(this.attributeService.hasActiveEnvironment, checks?.entityNames.get(menu.row!.node.id))
}

// The tree takes the focus first: the dialog gives it back there, and the menu is gone by then
chooseColumns(id: string) {
  this.treeElement()?.nativeElement.focus()
  this.commands.chooseColumns(id)
}

cut(id: string) {
  void this.clipboard.cut(id)
}

copy(id: string) {
  void this.clipboard.copy(id)
}

paste(id: string) {
  void this.clipboard.paste(id)
}

// The menu selected the row when it opened, so the panel shows this node
showMetadata() {
  this.uiEvents.requestMetadata('open')
}

move(id: string, offset: -1 | 1) {
  this.commands.move(id, offset)
}

// The right click selects the row it is on, then the menu opens for it
onContextMenu(id: string) {
  this.selectNode(id)
}

// The ⋯ button opens the menu that the right click opens, below the button
openRowMenu(id: string, event: MouseEvent) {
  this.selectNode(id)
  const button = event.currentTarget as HTMLElement
  const box = button.getBoundingClientRect()
  button.closest('.tree-row')?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: box.left, clientY: box.bottom }))
}

// The menu focuses its first item, and a disabled one cannot take the focus: the keys would stay with the tree
onMenuOpened(id: string) {
  this.menuId = id
  afterNextRender(() => {
    const menu = this.rowMenu()
    const item = menu?.items.find(candidate => !candidate.disabled)
    if (menu && item && !menu.nativeElement.contains(document.activeElement)) menu.setActiveMenuItem(item)
  }, { injector: this.injector })
}

// Back to the tree: the menu returns the focus to the row, which cannot take it
onMenuClosed() {
  this.menuId = null
  this.treeElement()?.nativeElement.focus()
}

// Cut, Copy and Paste of the keys and of the menu bar. In the capture phase and on the document: with a selection
// elsewhere on the page the event starts there, and the editor would take it, while the focus is on the tree
private listenToClipboard() {
  const handle = (event: ClipboardEvent) => {
    if (document.activeElement === this.treeElement()?.nativeElement) this.clipboard.handle(event)
  }
  for (const type of ['copy', 'cut', 'paste'] as const) {
    document.addEventListener(type, handle, true)
    this.destroyRef.onDestroy(() => document.removeEventListener(type, handle, true))
  }
}

private openMenuOfSelectedRow() {
  const tree = this.treeElement()?.nativeElement
  const row = tree?.querySelector<HTMLElement>('.tree-row.selected')
  if (!row) return
  const box = row.getBoundingClientRect()
  row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: box.left + 32, clientY: box.bottom }))
}

removeNode(id: string) {
  this.commands.remove(id)
}

toggleOff(id: string) {
  this.commands.toggleOff(id)
}

// The keys of the tree do not work while the eye has the focus. The tree takes it first, so that a question about
// unparsed edits takes it from the tree and gives it back there
onEyeClick(id: string) {
  this.treeElement()?.nativeElement.focus()
  this.toggleOff(id)
}

// Types the untyped context of the row template
asRow(row: TreeRow): TreeRow {
  return row
}

getNodeIcon(row: TreeRow): string | undefined {
  return NODE_ICONS[row.node.tag]
}
}

function sameSelection(a: BuilderState, b: BuilderState): boolean {
  return a.selectedId === b.selectedId && a.epoch === b.epoch
}

function sameRows(a: BuilderState, b: BuilderState): boolean {
  return a.tree === b.tree && a.collapsedIds === b.collapsedIds
}
