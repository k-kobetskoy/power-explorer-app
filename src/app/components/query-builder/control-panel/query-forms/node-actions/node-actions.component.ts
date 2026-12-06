import { Component, Input, ChangeDetectionStrategy } from '@angular/core';

import { NodeTreeService } from '../../../services/node-tree.service';
import { QueryNode } from '../../../models/query-node';
import { MatTooltipModule } from '@angular/material/tooltip';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { NgIcon } from '@ng-icons/core';
@Component({
    selector: 'app-node-actions',
    imports: [
        NgIcon,
        HlmButtonImports,
        MatTooltipModule
    ],
    templateUrl: './node-actions.component.html',
    changeDetection: ChangeDetectionStrategy.Eager,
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
