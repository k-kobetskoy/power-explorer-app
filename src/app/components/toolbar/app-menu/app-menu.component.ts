import { ChangeDetectionStrategy, Component, ElementRef, HostListener, ViewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideInfo, lucideSettings } from '@ng-icons/lucide';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { HlmDialogService } from '@spartan-ng/helm/dialog';
import { HlmDropdownMenuImports } from '@spartan-ng/helm/dropdown-menu';
import { AboutDialogComponent } from './about-dialog/about-dialog.component';
import { SettingsDialogComponent } from './settings-dialog/settings-dialog.component';

/** The application menu in the toolbar. It is available with or without a signed-in account. */
@Component({
    imports: [CommonModule, NgIcon, HlmButtonImports, HlmDropdownMenuImports],
    selector: 'app-menu',
    providers: [provideIcons({ lucideSettings, lucideInfo })],
    templateUrl: './app-menu.component.html',
    changeDetection: ChangeDetectionStrategy.OnPush,
    styleUrls: ['./app-menu.component.css']
})
export class AppMenuComponent {
  @ViewChild('menuButton', { read: ElementRef }) private menuButton: ElementRef<HTMLButtonElement>;
  private settingsDialogOpen = false;

  constructor(private dialog: HlmDialogService) { }

  /** Ctrl+, (Cmd+, on macOS) opens Settings; a second press does nothing while it is open. */
  @HostListener('document:keydown', ['$event'])
  onKeydown(event: KeyboardEvent) {
    if ((event.ctrlKey || event.metaKey) && event.key === ',') {
      event.preventDefault();
      this.openSettings(false);
    }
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
      contentClass: 'h-[610px] max-h-[calc(100vh-2rem)] overflow-hidden p-0 sm:max-w-[980px]',
      showCloseButton: false
    });
  }
}
