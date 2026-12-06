import { BrowserModule } from '@angular/platform-browser';
import { BrowserAnimationsModule } from '@angular/platform-browser/animations';
import { NgModule } from '@angular/core';
import { provideHttpClient, withInterceptorsFromDi, HTTP_INTERCEPTORS, withXhr } from '@angular/common/http';
import { AppRoutingModule } from './app-routing.module';
import { AppComponent } from './app.component';
import { HlmToasterImports } from '@spartan-ng/helm/sonner';
import { provideSpartanHlm } from '@spartan-ng/helm/utils';
import { ValidationService } from './components/query-builder/services/validation.service';
import { AuthCallbackComponent } from './components/auth-callback/auth-callback.component';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideArrowLeftRight, lucideChevronDown, lucideChevronRight, lucideChevronsUpDown, lucideCopy, lucideFolderOpen, lucidePanelRight, lucidePlay, lucidePlus, lucideSave, lucideShare2, lucideTrash2, lucideX } from '@ng-icons/lucide';
import { MatListModule } from '@angular/material/list';
import { MatTableModule } from '@angular/material/table';
import { MatRippleModule } from '@angular/material/core';
import { AngularSplitModule } from 'angular-split';
import { MatTabsModule } from '@angular/material/tabs';
import { CdkTreeModule } from '@angular/cdk/tree';
import { FormsModule } from '@angular/forms';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { MAT_FORM_FIELD_DEFAULT_OPTIONS, MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { ReactiveFormsModule } from '@angular/forms';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatSelectModule } from '@angular/material/select';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { BehaviorSubject } from 'rxjs';
import { ACTIVE_ACCOUNT_MODEL, ACTIVE_ENVIRONMENT_MODEL } from './models/tokens';
import { MatTooltipModule } from '@angular/material/tooltip';
import { ElectronHttpInterceptor } from './services/electron-http-interceptor.service';
import { RouterModule } from '@angular/router';
import { QueryBuilder } from './components/query-builder/query-builder.component';
import { EnvironmentModel } from './models/environment-model';
import { AccountInfo } from './models/account-info';

// Determine if running in Electron
const isElectron = window && window['electron'] !== undefined;

@NgModule({
  declarations: [
    AppComponent,
    AuthCallbackComponent,
  ],
  imports: [
    BrowserModule,
    BrowserAnimationsModule,
    AppRoutingModule,
    RouterModule,
    ...HlmButtonImports,
    NgIcon,
    MatListModule,
    MatRippleModule,
    AngularSplitModule,
    MatTabsModule,
    MatTooltipModule,
    FormsModule,
    CdkTreeModule,
    ...HlmToasterImports,
    MatAutocompleteModule,
    MatFormFieldModule,
    MatInputModule,
    MatCheckboxModule,
    MatSelectModule,
    MatSlideToggleModule,
    ReactiveFormsModule,
    MatTableModule
  ],
  providers: [
    provideSpartanHlm(),
    provideIcons({
      lucideArrowLeftRight, lucideChevronDown, lucideChevronRight, lucideChevronsUpDown, lucideCopy,
      lucideFolderOpen, lucidePanelRight, lucidePlay, lucidePlus, lucideSave, lucideShare2, lucideTrash2, lucideX
    }),
    { provide: MAT_FORM_FIELD_DEFAULT_OPTIONS, useValue: { appearance: 'outline' } },
    { provide: ACTIVE_ENVIRONMENT_MODEL, useValue: new BehaviorSubject<EnvironmentModel>(null) },
    { provide: ACTIVE_ACCOUNT_MODEL, useValue: new BehaviorSubject<AccountInfo>(null) },
    // Add Electron HTTP interceptor for Electron environment
    ...(isElectron ? [
      { provide: HTTP_INTERCEPTORS, useClass: ElectronHttpInterceptor, multi: true }
    ] : []),
    provideHttpClient(withXhr(), withInterceptorsFromDi()),    
    ValidationService
  ],
  bootstrap: [AppComponent]
})
export class AppModule { }