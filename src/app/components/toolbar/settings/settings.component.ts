import { Component, OnDestroy, OnInit, ChangeDetectionStrategy, ChangeDetectorRef } from '@angular/core';
import { HlmDropdownMenuImports } from '@spartan-ng/helm/dropdown-menu';
import { SessionService } from '../../../services/session.service';
import { SessionStore } from '../../../services/session-store';
import { take, takeUntil } from 'rxjs/operators';
import { CommonModule } from '@angular/common';
import { Observable, Subject } from 'rxjs';
import { AccountInfo } from 'src/app/models/account-info';

@Component({
    imports: [HlmDropdownMenuImports, CommonModule],
    selector: 'app-settings',
    templateUrl: './settings.component.html',
    changeDetection: ChangeDetectionStrategy.OnPush,
    styleUrls: ['./settings.component.css']
})
export class SettingsComponent implements OnInit, OnDestroy {
  initials: string = '';
  backgroundColor: string = 'var(--muted)';

  constructor(
    session: SessionStore,
    private electronAuthService: SessionService,
    private cdr: ChangeDetectorRef
  ) {
    this.activeAccount = session.account$;
  }

  readonly activeAccount: Observable<AccountInfo | null>;

  destroyed$ = new Subject<void>();

  ngOnInit() {
    this.activeAccount.pipe(takeUntil(this.destroyed$)).subscribe(account => {
      this.initials = this.getInitials(account?.name || '');
      this.backgroundColor = this.generateColor(account?.name || '');
      // the account changes after a sign-in, outside a template event
      this.cdr.markForCheck();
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




  onLogoutClick() {
    this.electronAuthService.logout().pipe(take(1)).subscribe(result => {
    });
  }

  ngOnDestroy() {
    this.destroyed$.next();
    this.destroyed$.complete();
  }
} 