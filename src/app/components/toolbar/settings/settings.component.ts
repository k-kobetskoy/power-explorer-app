import { Component, Inject, OnDestroy, OnInit, ChangeDetectionStrategy } from '@angular/core';
import { HlmDropdownMenuImports } from '@spartan-ng/helm/dropdown-menu';
import { HlmDialogService } from '@spartan-ng/helm/dialog';
import { AboutDialogComponent } from './about-dialog/about-dialog.component';
import { DesktopAuthService } from '../../../services/desktop-auth.service';
import { take, takeUntil } from 'rxjs/operators';
import { CommonModule } from '@angular/common';
import { ACTIVE_ACCOUNT_MODEL } from 'src/app/models/tokens';
import { AccountInfo } from 'src/app/models/account-info';
import { BehaviorSubject, Subject } from 'rxjs';
import { ThemePreference, ThemeService } from 'src/app/services/theme.service';
import { MetadataCacheSettingsService } from 'src/app/services/metadata-cache-settings.service';
import { CacheStorageService } from 'src/app/services/data-sorage/cache-storage.service';

@Component({
    imports: [HlmDropdownMenuImports, CommonModule],
    selector: 'app-settings',
    templateUrl: './settings.component.html',
    changeDetection: ChangeDetectionStrategy.Eager,
    styleUrls: ['./settings.component.css']
})
export class SettingsComponent implements OnInit, OnDestroy {
  initials: string = '';
  backgroundColor: string = 'var(--muted)';

  constructor(
    @Inject(ACTIVE_ACCOUNT_MODEL) public activeAccount: BehaviorSubject<AccountInfo>,
    private dialog: HlmDialogService,
    private electronAuthService: DesktopAuthService,
    private themeService: ThemeService,
    private cacheSettings: MetadataCacheSettingsService,
    private cacheStorage: CacheStorageService
  ) { }

  cacheMetadata$ = this.cacheSettings.enabled$;

  onCacheMetadataToggle() {
    this.cacheSettings.setEnabled(!this.cacheSettings.enabled);
    // What was loaded under the old setting is dropped, and the open lists load again under the new one
    this.cacheStorage.reload();
  }

  themePreference$ = this.themeService.preference$;
  themeOptions: { value: ThemePreference, label: string }[] = [
    { value: 'system', label: 'Same as system' },
    { value: 'light', label: 'Light' },
    { value: 'dark', label: 'Dark' }
  ];

  onThemeSelect(preference: ThemePreference) {
    this.themeService.setPreference(preference);
  }

  destroyed$ = new Subject<void>();

  ngOnInit() {
    this.activeAccount.pipe(takeUntil(this.destroyed$)).subscribe(account => {
      this.initials = this.getInitials(account?.name || '');
      this.backgroundColor = this.generateColor(account?.name || '');
    });
  }

  getInitials(name: string): string {
    const parts = name.split(' ');
    return parts.map(p => p[0]).join('').substring(0, 2).toUpperCase();
  }

 generateColor(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = name.charCodeAt(i) + ((hash << 5) - hash);
  }
  // Less saturated (40%) and a bit lighter (60%)
  const color = `hsl(${hash % 360}, 30%, 50%)`;
  return color;
}




  onAboutClick() {
    this.dialog.open(AboutDialogComponent, {
      contentClass: 'h-[610px] max-h-[calc(100vh-2rem)] overflow-hidden p-0 sm:max-w-[980px]',
      showCloseButton: false
    });
  }

  onLogoutClick() {
    this.electronAuthService.logout().pipe(take(1)).subscribe(result => {
    });
  }

  ngOnDestroy() {
    this.destroyed$.next();
    this.destroyed$.complete();
  }
} 