import { ChangeDetectionStrategy, ChangeDetectorRef, Component, DestroyRef, OnInit, inject, input } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AsyncPipe } from '@angular/common';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideEyeOff } from '@ng-icons/lucide';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { NodeTreeService } from '../../../services/node-tree.service';
import { BuilderCommandsService } from '../../../services/builder-commands.service';
import { turnedOffBy } from '../../../models/active-nodes';
import { QueryNode } from '../../../models/query-node';
import { QuickActionsComponent } from '../quick-actions/quick-actions.component';

/**
 * The frame every node form shares: the sticky quick actions of the node and the scrollable body.
 * The form puts its fields between the tags. Layout classes live in `src/styles/forms-styles.css`.
 */
@Component({
    imports: [QuickActionsComponent, AsyncPipe, NgIcon, HlmButtonImports],
    providers: [provideIcons({ lucideEyeOff })],
    selector: 'app-form-shell',
    template: `
<div class="control-panel-container">
  <div class="sticky-actions">
    <app-quick-actions [selectedNode]="selectedNode()"></app-quick-actions>
  </div>

  <div class="form-scrollable-content">
    <div class="form-container">
      @let off = turnedOffBy(selectedNode());
      @if (off) {
        <!-- The fields stay editable: a turned-off node is part of the query the user is still building -->
        <div class="mx-2.5 mb-3 flex min-h-8 items-center gap-2 rounded-lg border border-border bg-[var(--field)] px-2.5 py-1 text-[13px] text-muted-foreground" role="status" data-testid="off-banner">
          <ng-icon name="lucideEyeOff" class="text-[14px] shrink-0" />
          @if (off === selectedNode()) {
            <span>Off. Not sent to Dataverse.</span>
            <button hlmBtn variant="ghost" size="xs" type="button" class="ms-auto" (click)="commands.toggleOff(off)">Turn on</button>
          } @else {
            <span class="min-w-0 truncate">Off with its parent: {{ off.nodeDisplayValue$ | async }}.</span>
            <button hlmBtn variant="ghost" size="xs" type="button" class="ms-auto shrink-0" (click)="commands.toggleOff(off)">Turn on parent</button>
          }
        </div>
      }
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
export class FormShellComponent implements OnInit {
  readonly selectedNode = input.required<QueryNode>();
  readonly commands = inject(BuilderCommandsService);
  readonly turnedOffBy = turnedOffBy;

  private readonly nodeTree = inject(NodeTreeService);
  private readonly changeDetector = inject(ChangeDetectorRef);
  private readonly destroyRef = inject(DestroyRef);

  // The banner follows the tree: the node is turned off or on from the tree row, the menu or the keyboard too
  ngOnInit() {
    this.nodeTree.getNodeTree().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.changeDetector.markForCheck());
  }
}
