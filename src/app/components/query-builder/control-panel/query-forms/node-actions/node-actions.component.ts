import { Component, input, ChangeDetectionStrategy, ChangeDetectorRef, effect, inject } from '@angular/core';

import { NodeTreeService } from '../../../services/node-tree.service';
import { QueryNode } from '../../../models/query-node';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideCopyPlus, lucideEye, lucideEyeOff, lucideListPlus } from '@ng-icons/lucide';
import { tooltipWithKeys } from '../../../services/shortcuts/shortcut-table';
import { NodeTag, canBeTurnedOff } from '../../../models/node-types';
import { BuilderCommandsService } from '../../../services/builder-commands.service';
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
    providers: [provideIcons({ lucideCopyPlus, lucideEye, lucideEyeOff, lucideListPlus })],
    templateUrl: './node-actions.component.html',
    changeDetection: ChangeDetectionStrategy.OnPush,
    styleUrls: ['./node-actions.component.css']
})
export class NodeActionsComponent {
  private nodeTreeProcessorService = inject(NodeTreeService);

  private changeDetector = inject(ChangeDetectorRef);

  private unparsedEdits = inject(UnparsedEditsService);

  private commands = inject(BuilderCommandsService);

  readonly selectedNode = input<QueryNode>(undefined);
  readonly duplicateTooltip = tooltipWithKeys('duplicate');

  constructor() {
    // The button shows the state of the node, which the tree row can change too
    effect(onCleanup => {
      this.selectedNode();
      const subscription = this.nodeTreeProcessorService.treeChanged$.subscribe(() => this.changeDetector.markForCheck());
      onCleanup(() => subscription.unsubscribe());
    });

    // A value node can be added next to another only while the operator of its condition takes several values
    effect(onCleanup => {
      const parent = this.selectedNode()?.parent;
      if (this.selectedNode()?.tagName !== QueryNodeData.Value.TagName || !parent) return;
      const subscription = conditionOperator$(parent).subscribe(() => this.changeDetector.markForCheck());
      onCleanup(() => subscription.unsubscribe());
    });
  }

  canTurnOff(): boolean {
    return canBeTurnedOff(this.selectedNode()?.tagName as NodeTag);
  }

  toggleOff() {
    this.commands.toggleOff(this.selectedNode());
  }

  canAddSibling(): boolean {
    return canAddSiblingNode(this.selectedNode());
  }

  // Adds an empty node of the same type, not a copy
  addSiblingNode() {
    this.commands.addNode(this.selectedNode().nodeName, this.selectedNode().parent);
  }

  canDuplicate(): boolean {
    return this.nodeTreeProcessorService.canDuplicate(this.selectedNode());
  }

  duplicate() {
    this.commands.duplicate(this.selectedNode());
  }

  removeNode() {
    this.unparsedEdits.run(() => this.nodeTreeProcessorService.removeNode(this.selectedNode()));
  }
}
