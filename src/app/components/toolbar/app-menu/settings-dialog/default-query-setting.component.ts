import { ChangeDetectionStrategy, Component, ElementRef, inject, viewChild } from '@angular/core';
import { AsyncPipe } from '@angular/common';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { DefaultQueryService } from 'src/app/services/default-query.service';
import { CurrentQuery, TabCommands } from 'src/app/tabs/tab-commands';
import { STATUS_ICONS } from '../../../shared/status-icons';

interface Change {
  message: string;
  previous: string | null;
}

const REASONS = {
  unparsed: 'The XML editor has unparsed edits. Press Parse first.',
  none: 'This tab has no query yet.'
};

/** The setting "Default query": takes the query of the tab on screen, shows it and removes it. */
@Component({
  selector: 'app-default-query-setting',
  imports: [AsyncPipe, NgIcon, HlmButtonImports],
  providers: [provideIcons({ ...STATUS_ICONS })],
  host: { class: 'block' },
  templateUrl: './default-query-setting.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class DefaultQuerySettingComponent {
  private readonly service = inject(DefaultQueryService);
  private readonly takeButton = viewChild.required<ElementRef<HTMLButtonElement>>('takeButton');

  readonly query$ = this.service.query$;
  // The window is modal, so the tab behind it stays as it is
  private readonly current: CurrentQuery = inject(TabCommands).actions?.currentQuery() ?? { reason: 'none' };
  readonly refusal = 'reason' in this.current ? REASONS[this.current.reason] : null;
  change: Change | null = null;

  take(): void {
    if (!('xml' in this.current)) return;

    const previous = this.service.query?.xml ?? null;
    this.service.set(this.current.xml);
    this.change = previous === null ? null : { message: 'Default query replaced.', previous };
  }

  remove(): void {
    const previous = this.service.query?.xml ?? null;
    this.service.set(null);
    this.change = { message: 'Default query removed.', previous };
    this.focusTakeButton();
  }

  undo(previous: string | null): void {
    this.service.set(previous);
    this.change = null;
    this.focusTakeButton();
  }

  // The pressed button leaves with the change, and focus would fall back to <body>
  private focusTakeButton(): void {
    this.takeButton().nativeElement.focus();
  }
}
