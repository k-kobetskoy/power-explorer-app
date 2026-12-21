import { ChangeDetectionStrategy, Component, ViewEncapsulation, inject, input } from '@angular/core';
import { AsyncPipe } from '@angular/common';
import { ActivePaneService } from '../services/active-pane.service';
import { ShortcutHintService } from '../services/shortcuts/shortcut-hint.service';

/** The dot that says which pane has the keyboard, and the hint of the shortcut that was just pressed in that pane. */
@Component({
  selector: 'app-pane-indicator',
  imports: [AsyncPipe],
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    app-pane-indicator { display: inline-flex; align-items: center; gap: 8px; pointer-events: none; }
    app-pane-indicator .pane-dot { width: 8px; height: 8px; flex: none; border-radius: 50%; background: var(--muted-foreground); }
    app-pane-indicator .pane-dot.active { background: var(--active-pane); }
    app-pane-indicator .pane-hint { font-size: 12px; line-height: 20px; white-space: nowrap; color: var(--foreground); background: var(--background); border-radius: 4px; padding: 0 4px; }
    app-pane-indicator .pane-hint.muted { color: var(--muted-foreground); }
    app-pane-indicator .pane-hint-keys { color: var(--muted-foreground); margin-right: 6px; }
  `,
  template: `
    @if (hints.hint$ | async; as hint) {
      @if (hint.pane === pane()) {
        <span class="pane-hint" [class.muted]="hint.muted" data-testid="shortcut-hint" aria-hidden="true">
          @if (!hint.muted) { <span class="pane-hint-keys">{{ hint.keys }}</span> }{{ hint.text }}@if (hint.count > 1) { &times;{{ hint.count }} }
        </span>
      }
    }
    <span class="pane-dot" data-testid="pane-dot" aria-hidden="true" [class.active]="(activePane.pane$ | async) === pane()"></span>
  `
})
export class PaneIndicatorComponent {
  readonly pane = input.required<'builder' | 'editor'>();
  readonly activePane = inject(ActivePaneService);
  readonly hints = inject(ShortcutHintService);
}
