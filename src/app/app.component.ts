import { Component, OnInit, OnDestroy, ChangeDetectionStrategy } from '@angular/core';
import { DesktopAuthService } from './services/desktop-auth.service';
import { ElectronService } from './services/electron.service';
import { ThemeService } from './services/theme.service';

@Component({
    selector: 'app-root',
    templateUrl: './app.component.html',
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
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
    private electronAuthService: DesktopAuthService,
    private electronService: ElectronService,    
    // Injected so the saved or system theme is applied as soon as the app starts
    public readonly themeService: ThemeService,
  ) {
    // Check if we're running in an iframe
    this.isIframe = window !== window.parent && !window.opener;
  }

  ngOnInit(): void {
    this.electronAuthService.updateActiveAccount();
    this.electronAuthService.updateActiveEnvironment();

    if (this.electronService.isElectronApp) {
      this.electronService.send('app-ready');
      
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
    this.updateAvailableUnsubscribe = this.electronService.updater.onUpdateAvailable((info) => {
      this.updateInfo = info;
      this.showUpdateNotification = true;
    });
    
    // Listen for errors (for logging purposes)
    this.updateErrorUnsubscribe = this.electronService.updater.onUpdateError((error) => {
      console.error('[APP] Update error:', error);
    });
    
    // Trigger a check for updates
    this.electronService.updater.checkForUpdates()
      .catch(err => console.error('[APP] Error checking for updates:', err));
  }
  
  /**
   * Dismiss the update notification
   */
  dismissUpdateNotification(): void {
    this.showUpdateNotification = false;
  }
}