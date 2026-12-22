import { AsyncPipe } from '@angular/common';
import { RouterOutlet } from '@angular/router';
import { HlmToasterImports } from '@spartan-ng/helm/sonner';
import { Component, OnInit, OnDestroy, ChangeDetectionStrategy, ChangeDetectorRef } from '@angular/core';
import { SessionService } from './services/session.service';
import { ExternalLinks } from './platform/external-links';
import { PlatformInfo } from './platform/platform-info';
import { Updater } from './platform/updater';
import { ThemeService } from './services/theme.service';
import { RELEASES_PAGE_URL } from '../../shared/desktop-platform';

@Component({
    selector: 'app-root',
    templateUrl: './app.component.html',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [RouterOutlet, HlmToasterImports, AsyncPipe]
})
export class AppComponent implements OnInit, OnDestroy {

  title = 'PowerExplorer';
  isIframe = false;
  
  // Update notification properties
  showUpdateNotification = false;
  updateInfo: any = null;
  
  // Cleanup functions for update event listeners
  private updateAvailableUnsubscribe?: () => void;
  private updateErrorUnsubscribe?: () => void;

  constructor(
    private electronAuthService: SessionService,
    private platformInfo: PlatformInfo,
    private updater: Updater,
    private externalLinks: ExternalLinks,
    private cdr: ChangeDetectorRef,
    // Injected so the saved or system theme is applied as soon as the app starts
    public readonly themeService: ThemeService,
  ) {
    // Check if we're running in an iframe
    this.isIframe = window !== window.parent && !window.opener;
  }

  ngOnInit(): void {
    this.electronAuthService.updateActiveAccount();
    this.electronAuthService.updateActiveEnvironment();

    if (this.platformInfo.supportsUpdates) {
      // Check for updates
      this.setupAutoUpdateListeners();
    }
  }
  
  ngOnDestroy(): void {
    // Clean up event listeners
    if (this.updateAvailableUnsubscribe) {
      this.updateAvailableUnsubscribe();
    }
    
    if (this.updateErrorUnsubscribe) {
      this.updateErrorUnsubscribe();
    }
  }
  
  /**
   * Setup auto-update event listeners
   */
  private setupAutoUpdateListeners(): void {
    // For silent updates, we only need to listen for 'update-available'
    this.updateAvailableUnsubscribe = this.updater.onUpdateAvailable((info) => {
      this.updateInfo = info;
      this.showUpdateNotification = true;
      // the updater calls back from outside a template event: the view has to be told
      this.cdr.markForCheck();
    });
    
    // Listen for errors (for logging purposes)
    this.updateErrorUnsubscribe = this.updater.onUpdateError((error) => {
      console.error('[APP] Update error:', error);
    });
    
    // Trigger a check for updates
    this.updater.checkForUpdates()
      .catch(err => console.error('[APP] Error checking for updates:', err));
  }
  
  get manualUpdates(): boolean {
    return this.platformInfo.manualUpdates;
  }

  openReleasePage(): void {
    this.externalLinks.open(RELEASES_PAGE_URL);
  }

  /**
   * Dismiss the update notification
   */
  dismissUpdateNotification(): void {
    this.showUpdateNotification = false;
  }
}