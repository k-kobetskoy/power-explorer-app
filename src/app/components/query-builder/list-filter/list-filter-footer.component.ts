import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideListFilter } from '@ng-icons/lucide';
import { HlmSpinner } from '@spartan-ng/helm/spinner';
import { STATUS_ICONS } from '../../shared/status-icons';
import { ListFilterView } from '../models/list-filter';
import { ListFilterService } from '../services/list-filter.service';
import { ListFilterDialogService } from './list-filter-dialog.service';

type FooterAction = 'turn-on' | 'turn-off' | 'retry';

interface FooterRow {
  icon: 'filter' | 'spinner' | 'warning';
  text: string;
  /** `text` around the name: a long name is cut, and these stay whole. */
  before: string;
  name: string;
  after: string;
  /** For a list too narrow for the name. */
  short: string;
  action?: { kind: FooterAction, label: string };
}

const TURN_ON = { kind: 'turn-on', label: 'Turn on' } as const;
const TURN_OFF = { kind: 'turn-off', label: 'Turn off' } as const;
const RETRY = { kind: 'retry', label: 'Try again' } as const;

const line = (before: string, name: string, after = '') => ({ text: before + name + after, before, name, after });

export function footerRow({ status, name, shortName, hidden }: ListFilterView): FooterRow | null {
  const count = `${hidden.toLocaleString('en-US')} hidden`;
  switch (status) {
    case 'none': return { icon: 'filter', ...line('', 'Filter tables and columns…'), short: 'Filter…' };
    case 'off': return { icon: 'filter', ...line('', name, ' is off'), short: 'Off', action: TURN_ON };
    case 'on': return hidden
      ? { icon: 'filter', ...line('', name, ` · ${count}`), short: count, action: TURN_OFF }
      : { icon: 'filter', ...line('', name), short: '', action: TURN_OFF };
    case 'loading': return { icon: 'spinner', ...line('Loading ', name, '. Showing all'), short: 'Loading…', action: TURN_OFF };
    case 'failed': return { icon: 'warning', ...line('', name, ' not applied: could not load'), short: 'Failed', action: RETRY };
    case 'missing': return { icon: 'warning', ...line('', shortName, ' not found. Showing all'), short: 'Not found', action: TURN_OFF };
    case 'sign-in': return { icon: 'warning', ...line('Sign in to apply ', name), short: 'Sign in' };
    default: return null;
  }
}

/** The last row of a list of tables or columns: what filters it, and the way to the dialog. */
@Component({
  selector: 'app-list-filter-footer',
  imports: [NgIcon, HlmSpinner],
  providers: [provideIcons({ lucideListFilter, ...STATUS_ICONS })],
  host: { class: 'block shrink-0 empty:hidden' },
  template: `
    @let row = rowOf(view());
    @if (row) {
      <!-- The press must not take the focus: the field would apply the text typed so far.
        No tab stops: a list that opens moves the focus to the first one in it. The keyboard has keys of its own.
        Not hlmBtn: it takes the tabindex off -->
      <div class="pe-list-filter-footer @container flex h-9 items-center gap-1.5 border-t border-border ps-1 pe-1.5" data-testid="list-filter-footer"
        (mousedown)="$event.preventDefault()">
        <button type="button" tabindex="-1" [title]="row.text" [attr.aria-label]="row.text" (click)="openDialog()"
          class="flex h-6 min-w-0 items-center gap-1.5 rounded-[8px] px-2 text-xs text-muted-foreground outline-none hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50">
          @switch (row.icon) {
            @case ('spinner') { <hlm-spinner class="size-3.5 shrink-0" /> }
            @case ('warning') { <ng-icon name="peIconWarning" size="14" class="icon-warning shrink-0" aria-hidden="true" /> }
            @default { <ng-icon name="lucideListFilter" size="14" class="shrink-0" aria-hidden="true" /> }
          }
          <span class="flex min-w-0 whitespace-pre @max-[240px]:hidden">
            <span>{{ row.before }}</span>
            <span class="truncate">{{ row.name }}</span>
            <span>{{ row.after }}</span>
          </span>
          @if (row.short) {
            <span class="hidden truncate @max-[240px]:inline">{{ row.short }}</span>
          }
        </button>
        @if (row.action; as action) {
          <button type="button" tabindex="-1" (click)="run(action.kind)"
            class="ms-auto h-6 shrink-0 rounded-[8px] px-2 text-xs font-medium outline-none hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50">{{ action.label }}</button>
        }
      </div>
    }`,
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class ListFilterFooterComponent {
  private readonly listFilter = inject(ListFilterService);
  private readonly dialog = inject(ListFilterDialogService);

  readonly view = input<ListFilterView | null | undefined>(null);

  rowOf(view: ListFilterView | null | undefined): FooterRow | null {
    return view ? footerRow(view) : null;
  }

  openDialog(): void {
    this.dialog.open();
  }

  run(action: FooterAction): void {
    switch (action) {
      case 'turn-on': return this.listFilter.turnOn();
      case 'turn-off': return this.listFilter.turnOff();
      default: return this.listFilter.retry();
    }
  }
}
