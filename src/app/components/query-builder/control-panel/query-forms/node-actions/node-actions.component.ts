import { Component, input, ChangeDetectionStrategy, ChangeDetectorRef, effect, inject } from '@angular/core';

import { NodeTreeService } from '../../../services/node-tree.service';
import { QueryNode } from '../../../models/query-node';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { NgIcon } from '@ng-icons/core';
import { HlmTooltip } from '@spartan-ng/helm/tooltip';
import { QueryNodeData } from '../../../models/constants/query-node-data';
import { UnparsedEditsService } from '../../../services/unparsed-edits.service';
import { canAddSiblingNode, conditionOperator$ } from '../helpers/condition-operator';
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
  private nodeTreeProcessorService = inject(NodeTreeService);

  private changeDetector = inject(ChangeDetectorRef);

  private unparsedEdits = inject(UnparsedEditsService);

  readonly selectedNode = input<QueryNode>(undefined);

  constructor() {
    // A value node can be added next to another only while the operator of its condition takes several values
    effect(onCleanup => {
      const parent = this.selectedNode()?.parent;
      if (this.selectedNode()?.tagName !== QueryNodeData.Value.TagName || !parent) return;
      const subscription = conditionOperator$(parent).subscribe(() => this.changeDetector.markForCheck());
      onCleanup(() => subscription.unsubscribe());
    });
  }

  canAddSibling(): boolean {
    return canAddSiblingNode(this.selectedNode());
  }

  // Adds an empty node of the same type, not a copy
  addSiblingNode() {
    this.unparsedEdits.run(() => this.nodeTreeProcessorService.addNode(this.selectedNode().nodeName, this.selectedNode().parent));
  }

  removeNode() {
    this.unparsedEdits.run(() => this.nodeTreeProcessorService.removeNode(this.selectedNode()));
  }
}
