import { AsyncPipe } from '@angular/common';
import {
  ChangeDetectionStrategy, ChangeDetectorRef, Component, DestroyRef, ElementRef, OnInit, ViewChild, inject
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideUserPlus } from '@ng-icons/lucide';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { HlmSpinner } from '@spartan-ng/helm/spinner';
import { Observable, Subject, combineLatest, filter, map, merge, switchMap } from 'rxjs';
import { accountName, avatarColor, initials } from '../../components/shared/avatar';
import { ConnectionsDesktopComponent } from '../../components/toolbar/connections/connections-desktop/connections-desktop.component';
import { AccountInfo } from '../../models/account-info';
import { LoginResult } from '../../platform/auth-provider';
import { SESSION_ID } from '../../services/session-id';
import { SessionStore } from '../../services/session-store';
import { SessionService } from '../../services/session.service';
import { TabAccounts } from '../tab-accounts';
import { TabActivity } from '../tab-activity';
import { TabScreen } from '../tab-screen';

interface AccountRow {
  id: string;
  account: AccountInfo;
  otherTabs: number;
}

/** The buttons that start a sign-in, besides the rows of the accounts */
const SIGN_IN = 'sign-in';
const ANOTHER = 'another';

/** The page of a tab before it has an environment: first the account, then the environment */
@Component({
  selector: 'app-start-screen',
  imports: [AsyncPipe, NgIcon, HlmButtonImports, HlmSpinner, ConnectionsDesktopComponent],
  providers: [provideIcons({ lucideUserPlus })],
  templateUrl: './start-screen.component.html',
  styleUrls: ['./start-screen.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class StartScreenComponent implements OnInit {
  readonly signInKey = SIGN_IN;
  readonly anotherKey = ANOTHER;

  private readonly session = inject(SessionService);
  private readonly screen = inject(TabScreen);
  private readonly tab = inject(TabActivity);
  private readonly sessionId = inject(SESSION_ID);
  private readonly changeDetector = inject(ChangeDetectorRef);
  private readonly destroyRef = inject(DestroyRef);

  readonly account$ = inject(SessionStore).account$;
  private readonly tabAccounts$ = inject(TabAccounts).list$;
  rows$: Observable<AccountRow[]>;
  private readonly signedIn$ = new Subject<void>();

  /** The button whose sign-in is running; the others wait for it */
  pending: string | null = null;
  error: { key: string, message: string } | null = null;
  choosingAccount = false;
  private first: HTMLElement | undefined;

  ngOnInit(): void {
    // Another tab may have signed an account in or out while this one was hidden
    const accounts$ = merge(this.tab.active$.pipe(filter(Boolean)), this.signedIn$).pipe(
      switchMap(() => this.session.getAccounts()));
    this.rows$ = combineLatest([accounts$, this.tabAccounts$]).pipe(
      map(([accounts, tabs]) => accounts.map(account => {
        const id = account.homeAccountId ?? account.username ?? '';
        return { id, account, otherTabs: tabs.filter(tab => tab.accountId === id && tab.sessionId !== this.sessionId).length };
      })));
    this.session.updateActiveAccount();
  }

  initialsOf(account: AccountInfo): string {
    return initials(accountName(account));
  }

  colorOf(account: AccountInfo): string {
    return avatarColor(accountName(account));
  }

  useAccount(id: string, button: HTMLElement): void {
    this.run(id, button, this.session.useAccount(id));
  }

  signIn(button: HTMLElement): void {
    // "Change account" must not expect the account that the session remembers
    this.run(SIGN_IN, button, this.choosingAccount ? this.session.signInWithAnotherAccount() : this.session.signIn());
  }

  signInWithAnotherAccount(button: HTMLElement): void {
    this.run(ANOTHER, button, this.session.signInWithAnotherAccount());
  }

  continueWithoutEnvironment(): void {
    this.screen.show('builder');
  }

  changeAccount(): void {
    this.choosingAccount = true;
    this.error = null;
  }

  /** The first button of the account step takes the focus when it appears. The setter also runs on later changes */
  @ViewChild('first') set firstButton(button: ElementRef<HTMLElement> | undefined) {
    const element = button?.nativeElement;
    if (element && element !== this.first && this.tab.active) {
      element.focus();
    }
    this.first = element;
  }

  private run(key: string, button: HTMLElement, signIn$: Observable<LoginResult>): void {
    this.pending = key;
    this.error = null;
    signIn$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(result => {
      this.pending = null;
      if (result.success) {
        this.choosingAccount = false;
        this.signedIn$.next();
      } else {
        this.error = { key, message: `Sign-in was not completed. ${(result.error ?? '').split('\n')[0]}` };
        this.returnFocus(button);
      }
      this.changeDetector.markForCheck();
    });
  }

  /** A disabled button loses the focus. It goes back unless the user has moved it elsewhere */
  private returnFocus(button: HTMLElement): void {
    // Enables the button again
    this.changeDetector.detectChanges();
    if (this.tab.active && (document.activeElement === button || document.activeElement === document.body)) {
      button.focus();
    }
  }
}
