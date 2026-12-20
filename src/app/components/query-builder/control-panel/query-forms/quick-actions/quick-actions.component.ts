import { Component, OnInit, ChangeDetectionStrategy, ChangeDetectorRef, DestroyRef, effect, inject, input } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NodeTreeService } from '../../../services/node-tree.service';
import { QueryNode } from '../../../models/query-node';
import { AttributeData, EntityAttributeData } from '../../../models/constants/attribute-data';
import { AttributeNames } from '../../../models/constants/attribute-names';
import { QueryNodeData } from '../../../models/constants/query-node-data';
import { ReactiveFormsModule } from '@angular/forms';

import { HlmButtonImports } from '@spartan-ng/helm/button';
import { NgIcon } from '@ng-icons/core';
import { NodeActionsComponent } from '../node-actions/node-actions.component';
import { UnparsedEditsService } from '../../../services/unparsed-edits.service';
import { conditionOperator$, takesValueNodes } from '../helpers/condition-operator';
@Component({
    imports: [
        NgIcon,
        HlmButtonImports,
        NodeActionsComponent,
        ReactiveFormsModule
    ],
    selector: 'app-quick-actions',
    templateUrl: './quick-actions.component.html',
    styleUrls: ['./quick-actions.component.css'],
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class QuickActionsComponent implements OnInit {
  private nodeTreeProcessor = inject(NodeTreeService);
  private unparsedEdits = inject(UnparsedEditsService);


  readonly selectedNode = input<QueryNode>(undefined);

  private changeDetector = inject(ChangeDetectorRef);
  private destroyRef = inject(DestroyRef);

  constructor() {
    // The actions of a condition depend on its operator
    effect(onCleanup => {
      const node = this.selectedNode();
      if (node?.tagName !== QueryNodeData.Condition.TagName) return;
      const subscription = conditionOperator$(node).subscribe(() => this.changeDetector.markForCheck());
      onCleanup(() => subscription.unsubscribe());
    });
  }

  // The actions of the root depend on the tree: its entity can be removed while the root stays selected
  ngOnInit() {
    this.nodeTreeProcessor.getNodeTree()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.changeDetector.markForCheck());
  }

  addNode(nodeName: string) {
    this.unparsedEdits.run(() => this.nodeTreeProcessor.addNode(nodeName));
  }
  
  getNodeActions(): string[] {
    const selectedNode = this.selectedNode();
    if(selectedNode.tagName === QueryNodeData.Fetch.TagName && selectedNode.next?.nodeName === QueryNodeData.Entity.NodeName) {
      return []
    }
    if (selectedNode.tagName === QueryNodeData.Condition.TagName && !takesValueNodes(selectedNode)) {
      return selectedNode.actions.filter(action => action !== QueryNodeData.Value.NodeName);
    }
    return selectedNode.actions;
  }

  // The fetch root cannot be copied or deleted
  hasNodeActions(): boolean {
    return this.selectedNode().tagName !== QueryNodeData.Fetch.TagName;
  }

  deleteNode() {
    this.unparsedEdits.run(() => this.nodeTreeProcessor.removeNode(this.selectedNode()));
  }
}
