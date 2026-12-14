import { Component, Input, ChangeDetectionStrategy } from '@angular/core';

import { NodeTreeService } from '../../../services/node-tree.service';
import { QueryNode } from '../../../models/query-node';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { NgIcon } from '@ng-icons/core';
import { HlmTooltip } from '@spartan-ng/helm/tooltip';
@Component({
    selector: 'app-node-actions',
    imports: [
    HlmTooltip,
        NgIcon,
        HlmButtonImports,
    ],
    templateUrl: './node-actions.component.html',
    changeDetection: ChangeDetectionStrategy.OnPush,
    styleUrls: ['./node-actions.component.css']
})
export class NodeActionsComponent {
  @Input() selectedNode: QueryNode;

  constructor(
    private nodeTreeProcessorService: NodeTreeService
  ) {}

  // Adds an empty node of the same type, not a copy
  addSiblingNode() {
    this.nodeTreeProcessorService.addNode(this.selectedNode.nodeName, this.selectedNode.parent);
  }

  removeNode() {
    this.nodeTreeProcessorService.removeNode(this.selectedNode);
  }
}
