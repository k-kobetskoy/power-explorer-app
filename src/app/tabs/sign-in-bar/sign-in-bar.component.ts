import { AsyncPipe } from '@angular/common';
import {
  ChangeDetectionStrategy, ChangeDetectorRef, Component, DestroyRef, ElementRef, Injector, afterNextRender, inject
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideLogIn } from '@ng-icons/lucide';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { HlmSpinner } from '@spartan-ng/helm/spinner';
import { catchError, of } from 'rxjs';
import { LoginResult } from '../../platform/auth-provider';
import { SessionStore } from '../../services/session-store';
import { SessionService } from '../../services/session.service';
import { TabActivity } from '../tab-activity';

/** Above the panes of a restored tab whose sign-in expired. Nothing opens until the user asks */
@Component({
  selector: 'app-sign-in-bar',
  imports: [AsyncPipe, NgIcon, HlmButtonImports, HlmSpinner],
  providers: [provideIcons({ lucideLogIn })],
  templateUrl: './sign-in-bar.component.html',
  styleUrls: ['./sign-in-bar.component.css'],
  host: { role: 'status' },
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class SignInBarComponent {
  private readonly session = inject(SessionService);
  private readonly store = inject(SessionStore);
  private readonly tab = inject(TabActivity);
  private readonly host: ElementRef<HTMLElement> = inject(ElementRef);
  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);
  private readonly changeDetector = inject(ChangeDetectorRef);

  readonly environment$ = this.store.environment$;
  readonly account$ = this.store.account$;
  readonly signingIn$ = this.session.connecting$;
  error: string | null = null;

  signIn(button: HTMLElement): void {
    const { environment } = this.store;
    if (!environment) {
      return;
    }
    this.error = null;
    this.session.signInTo(environment).pipe(
      catchError(error => of<LoginResult>({ success: false, error: error?.message })),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe(result => {
      if (result.success) {
        // The bar goes away: the focus moves on to the query
        this.moveFocus(button, this.host.nativeElement.parentElement?.querySelector<HTMLElement>('[data-tree]'));
      } else {
        this.error = (result.error || 'Sign-in was not completed.').split('\n')[0];
        this.changeDetector.markForCheck();
        // The button is still disabled here: a disabled button takes no focus
        afterNextRender(() => this.moveFocus(button, button), { injector: this.injector });
      }
    });
  }

  /** Only when the tab is on screen and the user has not moved the focus elsewhere */
  private moveFocus(button: HTMLElement, target: HTMLElement | null | undefined): void {
    if (this.tab.active && (document.activeElement === button || document.activeElement === document.body)) {
      target?.focus();
    }
  }
}
