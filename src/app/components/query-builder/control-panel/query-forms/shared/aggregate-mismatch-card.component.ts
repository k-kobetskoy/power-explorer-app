import { AsyncPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnInit, inject, input } from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideInfo } from '@ng-icons/lucide';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { Observable, merge } from 'rxjs';
import { distinctUntilChanged, map, startWith } from 'rxjs/operators';
import { QueryNode } from '../../../models/query-node';
import { AggregateMismatches, findAggregateMismatches, firstMismatch, mismatchText } from '../../../services/aggregate-aliases';
import { NodeTreeService } from '../../../services/node-tree.service';

const FOCUS_TRIES = 20;

/**
 * Under the checkboxes of the Fetch form: after Aggregate is switched, how many attributes and orders no longer fit
 * the query. The switch deletes nothing, so this says what is left to fix, and Show first goes to the first of them.
 */
@Component({
  selector: 'app-aggregate-mismatch-card',
  imports: [AsyncPipe, NgIcon, HlmButtonImports],
  providers: [provideIcons({ lucideInfo })],
  styles: [':host { display: block; } :host:empty { display: none; }'],
  template: `
    @let state = state$ | async;
    @if (state?.text) {
      <div role="status" class="flex items-start gap-1.5 rounded-md border border-transparent bg-muted/50 px-2.5 py-2 text-xs text-pretty text-muted-foreground">
        <ng-icon name="lucideInfo" class="mt-px shrink-0 text-sm" aria-hidden="true" />
        <span class="min-w-0 flex-1 [overflow-wrap:anywhere]">{{ state.text }}</span>
        <button hlmBtn variant="outline" size="xs" type="button" class="shrink-0" (click)="showFirst(state.mismatches)">Show first</button>
      </div>
    }`,
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class AggregateMismatchCardComponent implements OnInit {
  private readonly nodeTree = inject(NodeTreeService);

  readonly node = input.required<QueryNode>();

  state$: Observable<{ text: string; mismatches: AggregateMismatches }>;

  ngOnInit(): void {
    const root = this.node();
    // The nodes to fix are other nodes: only the tree reports that one is added, removed or edited
    this.state$ = merge(this.nodeTree.treeChanged$, root.attributes$).pipe(
      startWith(null),
      map(() => findAggregateMismatches(root)),
      map(mismatches => ({ text: mismatchText(mismatches), mismatches })),
      distinctUntilChanged((a, b) => a.text === b.text && firstMismatch(a.mismatches)?.node === firstMismatch(b.mismatches)?.node)
    );
  }

  /** Selects the first node to fix, shows it in the tree and puts the focus in the field to change; the form is made after the selection. */
  showFirst(mismatches: AggregateMismatches): void {
    const target = firstMismatch(mismatches);
    if (!target) {
      return;
    }

    for (let parent = target.node.parent; parent; parent = parent.parent) {
      this.nodeTree.expandNode(parent);
    }
    this.nodeTree.selectedNode$ = target.node;

    let tries = 0;
    const focus = () => {
      const field = document.getElementById(target.focusId);
      if (field) {
        field.focus();
      } else if (++tries < FOCUS_TRIES) {
        setTimeout(focus, 50);
      }
    };
    setTimeout(focus);
  }
}
