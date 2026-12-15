import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { QueryNode } from '../../../models/query-node';
import { QuickActionsComponent } from '../quick-actions/quick-actions.component';

/**
 * The frame every node form shares: the sticky quick actions of the node and the scrollable body.
 * The form puts its fields between the tags. Layout classes live in `src/styles/forms-styles.css`.
 */
@Component({
    imports: [QuickActionsComponent],
    selector: 'app-form-shell',
    template: `
<div class="control-panel-container">
  <div class="sticky-actions">
    <app-quick-actions [selectedNode]="selectedNode()"></app-quick-actions>
  </div>

  <div class="form-scrollable-content">
    <div class="form-container">
      <div class="form-body">
        <ng-content />
      </div>
    </div>
  </div>
</div>`,
    // The shell adds no box of its own: the layout rules see the same tree as before
    styles: [':host { display: contents; }'],
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class FormShellComponent {
  readonly selectedNode = input<QueryNode>(undefined);
}
