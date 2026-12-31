import { AsyncPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnInit, inject, input } from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideChevronRight, lucideListChecks } from '@ng-icons/lucide';
import { Observable, combineLatest, distinctUntilChanged, map, startWith } from 'rxjs';
import { SessionStore } from 'src/app/services/session-store';
import { indexOf } from '../../../core/tree-index';
import { QueryNodeData } from '../../../models/constants/query-node-data';
import { BuilderCommandsService } from '../../../services/builder-commands.service';
import { QueryChecksService } from '../../../services/query-checks.service';
import { QueryStore } from '../../../store/query-store';
import { addActionsOf } from '../helpers/node-actions';
import { columnsBlockedBy, columnsInQuery } from './column-picker';

interface EntryView {
  readonly text: string;
  readonly disabled: boolean;
}

/** The row of the form of an entity or a link-entity that opens the column picker. */
@Component({
  selector: 'app-columns-entry',
  imports: [AsyncPipe, NgIcon],
  providers: [provideIcons({ lucideChevronRight, lucideListChecks })],
  template: `
@if (view$ | async; as view) {
  <button type="button" data-testid="columns-entry" [attr.aria-disabled]="view.disabled || null" (click)="open(view)"
    class="flex h-9 w-full items-center gap-2 rounded-lg bg-[var(--field)] px-[11px] text-left text-[13px] outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-disabled:cursor-default not-aria-disabled:hover:bg-[var(--field-hover)]">
    <ng-icon name="lucideListChecks" size="15" class="shrink-0" />
    <span class="shrink-0">Columns</span>
    <span class="min-w-0 truncate text-muted-foreground" [title]="view.text">{{ view.text }}</span>
    <ng-icon name="lucideChevronRight" size="15" class="ms-auto shrink-0 text-muted-foreground" />
  </button>
}`,
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class ColumnsEntryComponent implements OnInit {
  readonly nodeId = input.required<string>();

  private readonly store = inject(QueryStore);
  private readonly checks = inject(QueryChecksService);
  private readonly session = inject(SessionStore);
  private readonly commands = inject(BuilderCommandsService);

  /** Null where the node has no columns to pick: a link that only filters the parent rows. */
  view$: Observable<EntryView | null>;

  ngOnInit(): void {
    const id = this.nodeId();
    const count$ = this.store.tree$.pipe(
      map(tree => {
        const index = indexOf(tree);
        const node = index.byId.get(id);
        return node && addActionsOf(index, id).includes(QueryNodeData.Attribute.NodeName) ? columnsInQuery(node).size : null;
      }),
      distinctUntilChanged()
    );
    const blocked$ = combineLatest([
      this.session.environment$.pipe(map(environment => !!environment)),
      this.checks.entityName$(id).pipe(startWith(undefined))
    ]).pipe(map(([connected, name]) => columnsBlockedBy(connected, name)), distinctUntilChanged());

    this.view$ = combineLatest([count$, blocked$]).pipe(map(([count, blocked]) => {
      if (count === null) return null;

      const text = blocked === 'no-environment' ? 'Connect to an environment to choose columns'
        : blocked === 'no-entity' ? 'Choose an entity first'
          : count ? `${count} in the query` : 'none in the query';
      return { text, disabled: blocked !== null };
    }));
  }

  open({ disabled }: EntryView): void {
    if (!disabled) this.commands.chooseColumns(this.nodeId());
  }
}
