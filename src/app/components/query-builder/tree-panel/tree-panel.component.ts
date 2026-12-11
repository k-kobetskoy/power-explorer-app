// TreePanelComponent - Added to fix component declaration issue
import { ChangeDetectionStrategy, Component, OnInit, ViewEncapsulation } from '@angular/core';
import { Observable } from 'rxjs';

import { QueryNodeTree } from 'src/app/components/query-builder/models/query-node-tree';
import { NodeTreeService } from '../services/node-tree.service';
import { QueryNode } from '../models/query-node';
import { CommonModule } from '@angular/common';
import { NgIcon } from '@ng-icons/core';
import { HlmTooltip } from '@spartan-ng/helm/tooltip';
const NODE_ICONS: Record<string, { src: string, alt: string }> = {
  'entity': { src: 'assets/icons/entity-icon.svg', alt: 'entity-icon' },
  'attribute': { src: 'assets/icons/attribute-icon.svg', alt: 'attribute-icon' },
  'filter': { src: 'assets/icons/filter-icon.svg', alt: 'filter-icon' },
  'condition': { src: 'assets/icons/condition-icon.svg', alt: 'condition-icon' },
  'link-entity': { src: 'assets/icons/link-icon.svg', alt: 'link-icon' },
  'order': { src: 'assets/icons/order-icon.svg', alt: 'order-icon' },
}

@Component({
    selector: 'app-tree-panel',
    templateUrl: './tree-panel.component.html',
    styleUrls: ['./tree-panel.component.css'],
    encapsulation: ViewEncapsulation.None,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [
    HlmTooltip,
        NgIcon,
        CommonModule,
    ]
})
export class TreePanelComponent implements OnInit {

dataSource$: Observable<QueryNodeTree>
selectedNode$: Observable<QueryNode>

constructor(
  private nodeTreeProcessor: NodeTreeService) { }

ngOnInit() {
  this.dataSource$ = this.nodeTreeProcessor.getNodeTree()
  this.selectedNode$ = this.nodeTreeProcessor.selectedNode$
}

selectNode(node: QueryNode) {
  this.nodeTreeProcessor.selectedNode$ = node
}

toggleNode(node: QueryNode) {
  this.nodeTreeProcessor.toggleNode(node)
}

// Adds an empty node of the same type, not a copy
addSiblingNode(node: QueryNode) {
  this.nodeTreeProcessor.addNode(node.nodeName, node.parent)
}

removeNode(node: QueryNode) {
  this.nodeTreeProcessor.removeNode(node)
}

// Types the untyped context of the row template
asNode(node: QueryNode): QueryNode {
  return node
}

// Icon of the node type; the root and the values have none
getNodeIcon(node: QueryNode): { src: string, alt: string } | undefined {
  return NODE_ICONS[node.tagName]
}
}
