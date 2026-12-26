import { ChangeDetectionStrategy, Component, ElementRef, EventEmitter, Input, OnDestroy, Output, ViewChild, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideInfo, lucideSettings, lucideUndo2 } from '@ng-icons/lucide';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { HlmDialogService } from '@spartan-ng/helm/dialog';
import { HlmDropdownMenuImports } from '@spartan-ng/helm/dropdown-menu';
import { AboutDialogComponent } from './about-dialog/about-dialog.component';
import { SettingsDialogComponent } from './settings-dialog/settings-dialog.component';
import { SettingsLauncherService } from '../../query-builder/services/shortcuts/settings-launcher.service';
import { ShortcutKeysService } from '../../query-builder/services/shortcuts/shortcut-keys.service';
import { isMacPlatform, keysLabel } from '../../query-builder/services/shortcuts/shortcut-table';
import { map } from 'rxjs';

/** The application menu in the toolbar. It is available with or without a signed-in account. */
@Component({
    imports: [CommonModule, NgIcon, HlmButtonImports, HlmDropdownMenuImports],
    selector: 'app-menu',
    providers: [provideIcons({ lucideSettings, lucideInfo, lucideUndo2 })],
    templateUrl: './app-menu.component.html',
    changeDetection: ChangeDetectionStrategy.OnPush,
    styleUrls: ['./app-menu.component.css']
})
export class AppMenuComponent implements OnDestroy {
  @ViewChild('menuButton', { read: ElementRef }) private menuButton: ElementRef<HTMLButtonElement>;
  private settingsDialogOpen = false;

  /** Whether there is a closed tab to bring back */
  @Input() canReopen = false;
  @Output() readonly reopenTab = new EventEmitter<void>();

  private readonly unregisterLauncher: () => void;

  private readonly dialog = inject(HlmDialogService);
  private readonly shortcutKeys = inject(ShortcutKeysService);

  /** The key of Settings as the user has it now, or nothing when the command has none. */
  readonly settingsKeys$ = this.keysLabel$('open-settings');
  readonly reopenKeys$ = this.keysLabel$('reopen-tab');

  constructor() {
    // Ctrl+, (Cmd+, on macOS) is a row of the shortcut table, and the user can change it; it opens Settings through the launcher
    this.unregisterLauncher = inject(SettingsLauncherService).register(() => this.openSettings(false));
  }

  ngOnDestroy() {
    this.unregisterLauncher();
  }

  private keysLabel$(id: string) {
    return this.shortcutKeys.keys$(id).pipe(map(keys => keys[0] ? keysLabel(keys[0], isMacPlatform()) : ''));
  }

  onSettingsClick() {
    this.openSettings(true);
  }

  private openSettings(restoreFocusToButton: boolean) {
    if (this.settingsDialogOpen) {
      return;
    }
    this.settingsDialogOpen = true;
    const ref = this.dialog.open(SettingsDialogComponent, {
      contentClass: 'h-[480px] max-h-[calc(100vh-2rem)] gap-0 overflow-hidden p-0 sm:max-w-[720px] motion-reduce:animate-none'
    });
    ref.closed$.subscribe(() => {
      this.settingsDialogOpen = false;
      // The menu item that opened the window is gone by now, so focus would fall back to <body>
      if (restoreFocusToButton) {
        this.menuButton?.nativeElement.focus();
      }
    });
  }

  onAboutClick() {
    this.dialog.open(AboutDialogComponent, {
      // The one row may shrink below its content, so a low window scrolls the text instead of cutting it off
      contentClass: 'max-h-[calc(100vh-2rem)] grid-rows-[minmax(0,1fr)] overflow-hidden p-0 sm:max-w-[980px]',
      showCloseButton: false
    });
  }
}
