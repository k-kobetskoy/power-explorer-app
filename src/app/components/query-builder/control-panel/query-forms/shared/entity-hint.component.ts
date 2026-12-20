import { AsyncPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnInit, inject, input } from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideInfo } from '@ng-icons/lucide';
import { Observable, merge } from 'rxjs';
import { distinctUntilChanged, map, startWith } from 'rxjs/operators';
import { QueryNode } from '../../../models/query-node';
import { NodeTreeService } from '../../../services/node-tree.service';
import { entityHint } from '../helpers/entity-hint';

/**
 * A short explanation at the top of the form of a filter, a condition or an order that sits in a link-entity:
 * what the link does to the rows, and how to filter or sort the main entity instead (Entity of a condition or an order).
 */
@Component({
  selector: 'app-entity-hint',
  imports: [AsyncPipe, NgIcon],
  providers: [provideIcons({ lucideInfo })],
  styles: [':host { display: block; } :host:empty { display: none; }'],
  template: `
    @let text = text$ | async;
    @if (text) {
      <div role="note" class="flex items-start gap-1.5 rounded-md border border-transparent bg-muted/50 px-2.5 py-2 text-xs text-pretty text-muted-foreground">
        <ng-icon name="lucideInfo" class="mt-px shrink-0 text-sm" aria-hidden="true" />
        <span class="min-w-0 flex-1 [overflow-wrap:anywhere]">{{ text }}</span>
      </div>
    }`,
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class EntityHintComponent implements OnInit {
  private readonly nodeTree = inject(NodeTreeService);

  readonly node = input.required<QueryNode>();

  text$: Observable<string | null>;

  ngOnInit(): void {
    const node = this.node();
    // The link, its type and alias are other nodes: only the tree reports a change of them
    this.text$ = merge(this.nodeTree.treeChanged$, node.attributes$).pipe(
      startWith(null),
      map(() => entityHint(node)),
      distinctUntilChanged()
    );
  }
}
