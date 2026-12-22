import { ChangeDetectionStrategy, Component, ViewEncapsulation, inject } from '@angular/core';
import { AsyncPipe } from '@angular/common';
import { map } from 'rxjs';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideChevronsDownUp, lucideChevronsUpDown, lucideEraser, lucideRedo2, lucideUndo2 } from '@ng-icons/lucide';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { HlmTooltip } from '@spartan-ng/helm/tooltip';
import { BuilderCommandsService } from '../services/builder-commands.service';
import { PaneIndicatorComponent } from '../pane-indicator/pane-indicator.component';
import { tooltipWithKeys } from '../services/shortcuts/shortcut-table';
import { ShortcutKeysService } from '../services/shortcuts/shortcut-keys.service';

/** The strip under the tree: the actions on the query as a whole. */
@Component({
  selector: 'app-builder-strip',
  imports: [AsyncPipe, NgIcon, HlmButtonImports, HlmTooltip, PaneIndicatorComponent],
  providers: [provideIcons({ lucideUndo2, lucideRedo2, lucideEraser, lucideChevronsUpDown, lucideChevronsDownUp })],
  encapsulation: ViewEncapsulation.None,
  styles: `
    app-builder-strip { display: block; flex: none; }
    app-builder-strip .builder-strip { display: flex; align-items: center; gap: 2px; height: 32px; padding: 0 10px 0 8px; border-top: 1px solid var(--border); }
    app-builder-strip .strip-disabled { opacity: 0.4; }
    app-builder-strip .strip-indicator { margin-left: auto; }
    app-builder-strip .strip-separator { width: 1px; height: 14px; margin: 0 4px; background: var(--border); }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="builder-strip" role="toolbar" aria-label="Query actions">
      <!-- aria-disabled and not disabled: a disabled button would drop the focus after the last step -->
      <button hlmBtn variant="ghost" size="icon-xs" type="button" data-testid="undo"
        aria-label="Undo" [hlmTooltip]="undoTooltip$ | async" [showDelay]="400"
        [attr.aria-disabled]="(commands.canUndo$ | async) ? null : true" [class.strip-disabled]="(commands.canUndo$ | async) === false"
        (click)="commands.undo()">
        <ng-icon name="lucideUndo2" />
      </button>
      <button hlmBtn variant="ghost" size="icon-xs" type="button" data-testid="redo"
        aria-label="Redo" [hlmTooltip]="redoTooltip$ | async" [showDelay]="400"
        [attr.aria-disabled]="(commands.canRedo$ | async) ? null : true" [class.strip-disabled]="(commands.canRedo$ | async) === false"
        (click)="commands.redo()">
        <ng-icon name="lucideRedo2" />
      </button>
      <span class="strip-separator" aria-hidden="true"></span>
      <button hlmBtn variant="ghost" size="icon-xs" type="button" data-testid="expand-all"
        aria-label="Expand all" hlmTooltip="Expand all" [showDelay]="400" (click)="commands.expandAll()">
        <ng-icon name="lucideChevronsUpDown" />
      </button>
      <button hlmBtn variant="ghost" size="icon-xs" type="button" data-testid="collapse-all"
        aria-label="Collapse all" hlmTooltip="Collapse all" [showDelay]="400" (click)="commands.collapseAll()">
        <ng-icon name="lucideChevronsDownUp" />
      </button>
      <span class="strip-separator" aria-hidden="true"></span>
      <button hlmBtn variant="ghost" size="icon-xs" type="button" data-testid="reset"
        aria-label="Reset query" hlmTooltip="Reset query" [showDelay]="400" (click)="commands.reset()">
        <ng-icon name="lucideEraser" />
      </button>
      <app-pane-indicator class="strip-indicator" pane="builder" />
    </div>
  `
})
export class BuilderStripComponent {
  readonly commands = inject(BuilderCommandsService);
  private readonly shortcutKeys = inject(ShortcutKeysService);
  readonly undoTooltip$ = this.shortcutKeys.keys$('undo').pipe(map(keys => tooltipWithKeys('Undo', keys)));
  readonly redoTooltip$ = this.shortcutKeys.keys$('redo').pipe(map(keys => tooltipWithKeys('Redo', keys)));
}
