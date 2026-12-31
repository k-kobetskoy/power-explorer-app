import { FloatFieldComponent } from '../../../shared/float-field/float-field.component';
import { Component, DestroyRef, OnInit, ChangeDetectionStrategy, Signal, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { DIALOG_DATA } from '@angular/cdk/dialog';
import { BrnDialogRef } from '@spartan-ng/brain/dialog';
import { AbstractControl, FormControl, ReactiveFormsModule, FormGroup, ValidationErrors, Validators } from '@angular/forms';
import { Observable } from 'rxjs';
import { AsyncPipe, NgTemplateOutlet } from '@angular/common';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideChevronDown, lucideChevronRight, lucideRefreshCw, lucideTrash2 } from '@ng-icons/lucide';
import { EnvironmentModel } from 'src/app/models/environment-model';
import { SessionStore } from 'src/app/services/session-store';
import { AccountInfo } from 'src/app/models/account-info';
import { SessionService } from 'src/app/services/session.service';
import { SESSION_ID } from 'src/app/services/session-id';
import { NotificationService } from 'src/app/services/notification.service';
import { isSameEnvironment, parseEnvironmentUrl } from 'src/app/services/environment-url';
import { EnvironmentDiscovery } from 'src/app/platform/environment-discovery';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { HlmDialogTitle } from '@spartan-ng/helm/dialog';
import { HlmInput } from '@spartan-ng/helm/input';
import { HlmSpinner } from '@spartan-ng/helm/spinner';
import type { DiscoveredEnvironment, DiscoveryResult } from '../../../../../../shared/discovery';
import { matchesSearch } from './environment-search';

function environmentUrlValidator(control: AbstractControl<string>): ValidationErrors | null {
  // An empty field is reported by the required validator
  return !control.value || parseEnvironmentUrl(control.value)
    ? null
    : { urlFormat: 'Enter a Dataverse address such as org.crm.dynamics.com' };
}

/** Where the connect attempt, or its failure, is shown */
export const MANUAL_ENTRY = 'manual';

@Component({
    selector: 'app-connections-desktop',
    templateUrl: './connections-desktop.component.html',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: {
        class: 'flex min-w-0 flex-col',
        '[style.max-height]': "inDialog ? 'min(800px, calc(100vh - 2rem))' : null"
    },
    providers: [provideIcons({ lucideChevronDown, lucideChevronRight, lucideRefreshCw, lucideTrash2 })],
    imports: [
        FloatFieldComponent,
        HlmButtonImports,
        HlmDialogTitle,
        HlmInput,
        HlmSpinner,
        NgIcon,
        ReactiveFormsModule,
        AsyncPipe,
        NgTemplateOutlet
    ]
})
export class ConnectionsDesktopComponent implements OnInit {
  readonly manualEntry = MANUAL_ENTRY;

  private readonly destroyRef = inject(DestroyRef);
  private readonly sessionId = inject(SESSION_ID);
  private destroyed = false;
  private discoveryRequest = 0;
  /** The list is a dialog of its own, or a part of the start screen */
  private readonly dialogRef = inject(BrnDialogRef, { optional: true });
  readonly inDialog = !!this.dialogRef;

  constructor(private notificationService: NotificationService,
    private authService: SessionService,
    private environmentDiscovery: EnvironmentDiscovery,
    session: SessionStore) {
    this.activeAccount = session.account$;
    this.activeEnvironment = toSignal(session.environment$, { initialValue: null });
  }

  readonly activeAccount: Observable<AccountInfo | null>;

  private readonly activeEnvironment: Signal<EnvironmentModel | null>;

  // The view state is held in signals: the dialog content around this component is OnPush,
  // so a plain field set by a late answer would not be rendered until the next click
  readonly recent = signal<EnvironmentModel[]>([]);
  /** null while loading. Nothing is kept between openings of the dialog */
  readonly discovery = signal<DiscoveryResult | null>(null);
  /** A dialog may open with the search filled in */
  readonly search = new FormControl(inject<{ search?: string }>(DIALOG_DATA, { optional: true })?.search ?? '',
    { nonNullable: true });
  readonly searchTerm = toSignal(this.search.valueChanges, { initialValue: this.search.value });

  /** The entry being connected to; every other action waits for it */
  readonly connecting = signal<string | null>(null);
  readonly waitingForSignIn = signal(false);
  readonly failure = signal<{ entry: string, message: string } | null>(null);
  readonly signingIn = signal(false);
  readonly signInError = signal<string | null>(null);
  readonly manualOpen = signal(false);
  /** Addresses of the available environments whose details are shown */
  private readonly expanded = signal<ReadonlySet<string>>(new Set());

  readonly busy = computed(() => !!this.connecting() || this.signingIn());

  readonly filteredRecent = computed(() => {
    const term = this.searchTerm();
    const discovered = this.discovery()?.environments;
    // A saved environment can also be found by the id and unique name discovery knows it by
    return this.recent().filter(saved => matchesSearch(saved, term)
      || discovered?.some(found => isSameEnvironment(saved, found) && matchesSearch(found, term)));
  });

  readonly filteredDiscovered = computed(() =>
    (this.discovery()?.environments ?? []).filter(found => matchesSearch(found, this.searchTerm())));

  environmentForm = new FormGroup({
    environmentUrl: new FormControl('', { nonNullable: true, validators: [Validators.required, environmentUrlValidator] }),
    friendlyName: new FormControl('My Environment', { nonNullable: true, validators: [Validators.required, Validators.maxLength(50)] })
  });

  ngOnInit() {
    this.destroyRef.onDestroy(() => this.destroyed = true);
    this.authService.connectSignInStarted$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.waitingForSignIn.set(!!this.connecting()));

    this.authService.updateActiveAccount();
    this.loadRecent();
    this.loadDiscovery();
  }

  isActive(environment: EnvironmentModel): boolean {
    const current = this.activeEnvironment();
    return !!current && isSameEnvironment(current, environment);
  }

  isExpanded(environment: DiscoveredEnvironment): boolean {
    return this.expanded().has(environment.url);
  }

  toggleDetails(environment: DiscoveredEnvironment): void {
    this.expanded.update(current => {
      const next = new Set(current);
      if (!next.delete(environment.url)) {
        next.add(environment.url);
      }
      return next;
    });
  }

  loadDiscovery(): void {
    const request = ++this.discoveryRequest;
    this.discovery.set(null);
    this.environmentDiscovery.discover(this.sessionId)
      .catch((error): DiscoveryResult => ({ success: false, error: error?.message || error?.error || 'The list of environments could not be loaded.' }))
      .then(result => {
        if (request === this.discoveryRequest) {
          this.discovery.set(result);
        }
      });
  }

  signIn(): void {
    if (this.busy()) {
      return;
    }
    // When the account was turned down, another one may help; otherwise the account of the session is expected
    const signIn$ = this.discovery()?.signInMayHelp
      ? this.authService.signInWithAnotherAccount()
      : this.authService.signIn();
    this.signingIn.set(true);
    this.signInError.set(null);
    signIn$.subscribe(result => {
      this.signingIn.set(false);
      if (result.success) {
        this.loadDiscovery();
      } else {
        this.signInError.set(`Sign-in was not completed. ${(result.error ?? '').split('\n')[0]}`);
      }
    });
  }

  connect(environment: EnvironmentModel, entry: string): void {
    if (this.busy()) {
      return;
    }
    if (this.isActive(environment)) {
      this.dialogRef?.close();
      return;
    }

    // Discovered entries carry more than the app keeps for an environment
    const { url, apiUrl, friendlyName, urlName } = environment;
    this.connecting.set(entry);
    this.waitingForSignIn.set(false);
    this.failure.set(null);

    this.authService.setActiveEnvironment({ url, apiUrl, friendlyName, urlName }).subscribe(result => {
      this.connecting.set(null);
      this.waitingForSignIn.set(false);

      if (this.destroyed) {
        // The dialog was closed while connecting, so there is no entry to show the reason at
        if (!result.success && result.reason !== 'superseded') {
          this.notificationService.showError(`Failed to connect to ${friendlyName}. ${result.error}`);
        }
      } else if (result.success) {
        this.dialogRef?.close();
      } else {
        this.failure.set({ entry, message: result.error ?? '' });
        // Connecting may have signed an account in, which makes the list available
        if (this.discovery()?.loginRequired) {
          this.loadDiscovery();
        }
      }
    });
  }

  connectByUrl(): void {
    const { environmentUrl, friendlyName } = this.environmentForm.getRawValue();
    const urls = parseEnvironmentUrl(environmentUrl);
    if (this.environmentForm.invalid || !urls) {
      this.environmentForm.markAllAsTouched();
      return;
    }
    this.connect({ ...urls, friendlyName }, MANUAL_ENTRY);
  }

  remove(environment: EnvironmentModel): void {
    this.authService.removeEnvironment(environment).subscribe({
      next: () => this.loadRecent(),
      error: () => this.notificationService.showError(`Failed to remove ${environment.friendlyName}`)
    });
  }

  private loadRecent(): void {
    this.authService.getEnvironments().subscribe({
      next: environments => this.recent.set(environments ?? []),
      error: () => this.notificationService.showError('Failed to load the recent environments')
    });
  }
}
