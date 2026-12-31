import { ChangeDetectionStrategy, Component, OnInit, inject, input } from '@angular/core';
import { AsyncPipe } from '@angular/common';
import { Observable, combineLatest, distinctUntilChanged, map } from 'rxjs';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideEyeOff } from '@ng-icons/lucide';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { BuilderCommandsService } from '../../../services/builder-commands.service';
import { BuilderState } from '../../../core/command';
import { ModelNode } from '../../../core/model-node';
import { indexOf } from '../../../core/tree-index';
import { TreeLabeller, TreeLabelsService } from '../../../services/tree-labels.service';
import { QueryStore } from '../../../store/query-store';
import { QuickActionsComponent } from '../quick-actions/quick-actions.component';

interface OffBanner {
  /** The node that was turned off: this one, or the parent it is off with. */
  readonly id: string;
  readonly own: boolean;
  readonly label: string;
  /** The tooltip of the tree row, with the names of the environment. */
  readonly title: string | null;
}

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
    <app-quick-actions [nodeId]="nodeId()"></app-quick-actions>
  </div>

  <div class="form-scrollable-content">
    <div class="form-container">
      @if (offBanner$ | async; as off) {
        <!-- The fields stay editable: a turned-off node is part of the query the user is still building -->
        <div class="mx-2.5 mb-3 flex min-h-8 items-center gap-2 rounded-lg border border-border bg-[var(--field)] px-2.5 py-1 text-[13px] text-muted-foreground" role="status" data-testid="off-banner">
          <ng-icon name="lucideEyeOff" class="text-[14px] shrink-0" />
          @if (off.own) {
            <span>Off. Not sent to Dataverse.</span>
            <button hlmBtn variant="ghost" size="xs" type="button" class="ms-auto" (click)="commands.toggleOff(off.id)">Turn on</button>
          } @else {
            <span class="min-w-0 truncate" [attr.title]="off.title">Off with its parent: {{ off.label }}.</span>
            <button hlmBtn variant="ghost" size="xs" type="button" class="ms-auto shrink-0" (click)="commands.toggleOff(off.id)">Turn on parent</button>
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
  readonly nodeId = input.required<string>();
  readonly commands = inject(BuilderCommandsService);

  private readonly store = inject(QueryStore);
  private readonly treeLabels = inject(TreeLabelsService);

  offBanner$: Observable<OffBanner | null>;

  // The banner follows the tree: the node is turned off or on from the tree row, the menu or the keyboard too
  ngOnInit() {
    this.offBanner$ = combineLatest([this.store.state$, this.treeLabels.labeller$]).pipe(
      map(([state, labellerOf]) => offBannerOf(state, this.nodeId(), labellerOf)),
      distinctUntilChanged((a, b) => a?.id === b?.id && a?.own === b?.own && a?.label === b?.label && a?.title === b?.title)
    );
  }
}

/** Names the topmost turned-off node: turning a nearer one on would leave this one off. */
function offBannerOf({ tree }: BuilderState, id: string, labellerOf: TreeLabeller): OffBanner | null {
  const { byId, parentOf } = indexOf(tree);
  let off: ModelNode | null = null;
  for (let node = byId.get(id); node; node = parentOf.get(node.id)) {
    if (node.disabled) off = node;
  }
  if (!off) return null;
  const { text, named } = labellerOf(tree)(off);
  return { id: off.id, own: off.id === id, label: named?.display ?? text, title: named?.title ?? null };
}
