import { AsyncPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnInit, inject, input } from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideInfo } from '@ng-icons/lucide';
import { Observable } from 'rxjs';
import { distinctUntilChanged, map } from 'rxjs/operators';
import { QueryStore } from '../../../store/query-store';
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
  private readonly store = inject(QueryStore);

  readonly nodeId = input.required<string>();

  text$: Observable<string | null>;

  ngOnInit(): void {
    const id = this.nodeId();
    this.text$ = this.store.tree$.pipe(
      map(tree => entityHint(tree, id)),
      distinctUntilChanged()
    );
  }
}
