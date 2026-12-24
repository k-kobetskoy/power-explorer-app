import { AsyncPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnInit, inject } from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideInfo } from '@ng-icons/lucide';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { Observable } from 'rxjs';
import { distinctUntilChanged, map } from 'rxjs/operators';
import { findAggregateMismatches, firstMismatch, mismatchText } from '../../../services/aggregate-aliases';
import { BuilderCommandsService } from '../../../services/builder-commands.service';
import { QueryStore } from '../../../store/query-store';
import { TabActivity } from '../../../../../tabs/tab-activity';

const FOCUS_TRIES = 20;

/** The first node to fix and the field to change in its form. */
interface Target {
  id: string;
  focusId: string;
}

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
        <button hlmBtn variant="outline" size="xs" type="button" class="shrink-0" (click)="showFirst(state.target)">Show first</button>
      </div>
    }`,
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class AggregateMismatchCardComponent implements OnInit {
  private readonly store = inject(QueryStore);
  private readonly commands = inject(BuilderCommandsService);
  private readonly tab = inject(TabActivity);

  state$: Observable<{ text: string; target: Target | null }>;

  ngOnInit(): void {
    this.state$ = this.store.tree$.pipe(
      map(tree => findAggregateMismatches(tree)),
      map(mismatches => {
        const first = firstMismatch(mismatches);
        return { text: mismatchText(mismatches), target: first && { id: first.node.id, focusId: first.focusId } };
      }),
      distinctUntilChanged((a, b) => a.text === b.text && a.target?.id === b.target?.id)
    );
  }

  /** Selects the first node to fix, shows it in the tree and puts the focus in the field to change; the form is made after the selection. */
  showFirst(target: Target | null): void {
    if (!target) {
      return;
    }

    this.commands.reveal(target.id);

    let tries = 0;
    const focus = () => {
      // The ids are the same in every tab: a tab that was hidden meanwhile would reach the field of another one
      if (!this.tab.active) return;
      const field = document.getElementById(target.focusId);
      if (field) {
        field.focus();
      } else if (++tries < FOCUS_TRIES) {
        // eslint-disable-next-line no-restricted-globals -- waits for the field to be drawn
        setTimeout(focus, 50);
      }
    };
    // eslint-disable-next-line no-restricted-globals -- waits for the form to be drawn
    setTimeout(focus);
  }
}
