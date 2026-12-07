import { Component, OnInit, Inject, ChangeDetectionStrategy, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { BrnDialogRef } from '@spartan-ng/brain/dialog';
import { AbstractControl, FormControl, ReactiveFormsModule, FormGroup, FormBuilder, ValidationErrors, Validators } from '@angular/forms';
import { BehaviorSubject } from 'rxjs';
import { finalize } from 'rxjs/operators';
import { AsyncPipe, CommonModule } from '@angular/common';
import { EnvironmentModel } from 'src/app/models/environment-model';
import { ACTIVE_ACCOUNT_MODEL, ACTIVE_ENVIRONMENT_MODEL } from 'src/app/models/tokens';
import { AccountInfo } from 'src/app/models/account-info';
import { DesktopAuthService } from 'src/app/services/desktop-auth.service';
import { NotificationService } from 'src/app/services/notification.service';
import { isSameEnvironment, parseEnvironmentUrl } from 'src/app/services/environment-url';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { HlmInput } from '@spartan-ng/helm/input';
import { HlmLabel } from '@spartan-ng/helm/label';
import { HlmSpinner } from '@spartan-ng/helm/spinner';
import { ConnectStage } from 'src/app/platform/connection-store';

// 'done' and 'failed' have no text: the toasts report the outcome
const STAGE_TEXTS: Partial<Record<ConnectStage, string>> = {
  'checking': 'Checking saved sign-in…',
  'waiting-for-browser': 'Finish signing in in your browser…'
};

function environmentUrlValidator(control: AbstractControl<string>): ValidationErrors | null {
  // An empty field is reported by the required validator
  return !control.value || parseEnvironmentUrl(control.value)
    ? null
    : { urlFormat: 'Enter a Dataverse address such as org.crm.dynamics.com' };
}

@Component({
    selector: 'app-connections-desktop',
    templateUrl: './connections-desktop.component.html',
    styleUrls: ['./connections-desktop.component.css'],
    changeDetection: ChangeDetectionStrategy.Eager,
    imports: [
        HlmButtonImports,
        HlmInput,
        HlmLabel,
        HlmSpinner,
        ReactiveFormsModule,
        AsyncPipe,
        CommonModule
    ]
})
export class ConnectionsDesktopComponent implements OnInit {

  constructor(private dialogRef: BrnDialogRef,
    private fb: FormBuilder,
    private notificationService: NotificationService,
    private authService: DesktopAuthService,
    @Inject(ACTIVE_ACCOUNT_MODEL) private activeAccount: BehaviorSubject<AccountInfo>,
    @Inject(ACTIVE_ENVIRONMENT_MODEL) private _activeEnvironmentModel: BehaviorSubject<EnvironmentModel>) { }

  environments$: BehaviorSubject<EnvironmentModel[]> = new BehaviorSubject<EnvironmentModel[]>([]);
  isLoading = false;
  isFormActive = false;
  isConnecting = false;
  stageText: string | null = null;
  private readonly destroyRef = inject(DestroyRef);
  selectedEnvironment: EnvironmentModel | null = null;
  
  environmentForm = new FormGroup({
    environmentUrl: new FormControl('', [Validators.required, environmentUrlValidator]),
    friendlyName: new FormControl('My Environment', [Validators.required, Validators.minLength(1), Validators.maxLength(50)])
  });
  
  ngOnInit() {
    this.isLoading = true;

    this.authService.connectStage$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(stage => this.stageText = STAGE_TEXTS[stage] ?? null);
    
    this.authService.getEnvironments().subscribe(environments => {
      this.environments$.next(environments);
      this.isLoading = false;
    });
  }

  updateFormActiveState() {
    if (this.environmentForm.dirty) {
      this.isFormActive = true;
    } else if (!this.selectedEnvironment) {
      this.isFormActive = this.environmentForm.dirty;
    }
  }
  

  createEnvironmentModel(url: string, friendlyName: string): EnvironmentModel {
    return { ...parseEnvironmentUrl(url), friendlyName: friendlyName };
  }

  connectToEnvironment() {
    if (this.selectedEnvironment) {
      // If an environment is selected, use that environment
      const current = this._activeEnvironmentModel.value;

      if (!current || !isSameEnvironment(current, this.selectedEnvironment)) {
        this.connect(this.selectedEnvironment);
      } else {
        this.notificationService.showInfo(`Already connected to ${this.selectedEnvironment.friendlyName}`);
        this.closeDialog();
      }
      return;
    }
    
    if (this.environmentForm.invalid) {
      this.notificationService.showError('Please correct validation errors before connecting');
      return;
    }
    
    const environmentUrl = this.environmentForm.get('environmentUrl').value;
    const friendlyName = this.environmentForm.get('friendlyName').value;
    const newEnvironment = this.createEnvironmentModel(environmentUrl, friendlyName);
    const current = this._activeEnvironmentModel.value;

    if (!current || !isSameEnvironment(current, newEnvironment)) {
      this.connect(newEnvironment);
    } else {
      this.notificationService.showInfo(`Already connected to ${friendlyName}`);
      this.closeDialog();
    }
  }

  private connect(environment: EnvironmentModel) {
    this.isConnecting = true;
    this.stageText = null;

    try {
      this.authService.setActiveEnvironment(environment)
        .pipe(finalize(() => this.isConnecting = false))
        .subscribe(success => {
          if (success) {
            this.closeDialog();
          }
        });
    } catch (error) {
      this.isConnecting = false;
      this.notificationService.showError(`Failed to connect to ${environment.friendlyName}`);
    }
  }

  closeDialog() {
    this.dialogRef.close();
  }
  
  onEnvironmentSelected(environment: EnvironmentModel) {
    this.selectedEnvironment = environment;
    this.isFormActive = false;
    
    this.environmentForm.markAsPristine();
    this.environmentForm.setErrors(null);
  }
  
  setFormActive(active: boolean) {
    if (active) {
      this.selectedEnvironment = null;
      // Restore validators when form becomes active
    } else {
      // Clear errors when form inactive
      this.environmentForm.get('friendlyName').setErrors(null);
    }
    this.isFormActive = active;
    
    // Force revalidation of the form
    this.environmentForm.updateValueAndValidity();
  }
  
  checkFormFocus(event: FocusEvent) {
    setTimeout(() => {
      const activeElement = document.activeElement;
      const form = document.querySelector('form');
      
      if (!form?.contains(activeElement)) {
        this.isFormActive = false;
      }
    }, 0);
  }  
}
