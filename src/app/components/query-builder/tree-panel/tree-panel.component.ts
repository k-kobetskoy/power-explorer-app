// TreePanelComponent - Added to fix component declaration issue
import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, OnInit, ViewEncapsulation, inject, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Observable } from 'rxjs';

import { QueryNodeTree } from 'src/app/components/query-builder/models/query-node-tree';
import { NodeTreeService } from '../services/node-tree.service';
import { QueryNode } from '../models/query-node';
import { QueryWarnings } from '../services/query-warnings';
import { CommonModule } from '@angular/common';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { STATUS_ICONS } from '../../shared/status-icons';
import { UnparsedEditsService } from '../services/unparsed-edits.service';
import { canAddSiblingNode } from '../control-panel/query-forms/helpers/condition-operator';
import { HlmTooltip } from '@spartan-ng/helm/tooltip';
import { lucideEye, lucideEyeOff } from '@ng-icons/lucide';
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
    providers: [provideIcons(STATUS_ICONS), provideIcons({ lucideEye, lucideEyeOff })],
    imports: [
    HlmTooltip,
        BuilderStripComponent,
        NgIcon,
        CommonModule,
    ]
})
export class TreePanelComponent implements OnInit {

dataSource$: Observable<QueryNodeTree>
selectedNode$: Observable<QueryNode>
warnings$: Observable<QueryWarnings>

private readonly unparsedEdits = inject(UnparsedEditsService)
private readonly commands = inject(BuilderCommandsService)
private readonly destroyRef = inject(DestroyRef)
private readonly treeElement = viewChild<ElementRef<HTMLElement>>('tree')

constructor(
  private nodeTreeProcessor: NodeTreeService) { }

ngOnInit() {
  // After a Parse the form that had the focus is gone
  this.unparsedEdits.focusTree$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.treeElement()?.nativeElement.focus())

  this.dataSource$ = this.nodeTreeProcessor.getNodeTree()
  this.selectedNode$ = this.nodeTreeProcessor.selectedNode$
  this.warnings$ = this.nodeTreeProcessor.warnings$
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
  this.unparsedEdits.run(() => this.nodeTreeProcessor.addNode(node.nodeName, node.parent))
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
