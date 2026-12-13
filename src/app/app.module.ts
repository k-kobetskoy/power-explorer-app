import { BrowserModule } from '@angular/platform-browser';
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
import { lucideArrowLeftRight, lucideArrowUpDown, lucideBox, lucideChevronDown, lucideChevronRight, lucideChevronsUpDown, lucideCircleAlert, lucideCopy, lucideDot, lucideEllipsis, lucideFolderOpen, lucideFunnel, lucideLink2, lucidePanelRight, lucidePlay, lucidePlus, lucideRefreshCw, lucideSave, lucideSettings2, lucideShare2, lucideTrash2, lucideX } from '@ng-icons/lucide';
import { AngularSplitModule } from 'angular-split';
import { FormsModule } from '@angular/forms';
import { ReactiveFormsModule } from '@angular/forms';
import { BehaviorSubject } from 'rxjs';
import { ACTIVE_ACCOUNT_MODEL, ACTIVE_ENVIRONMENT_MODEL } from './models/tokens';
import { AuthHttpInterceptor } from './services/auth-http-interceptor.service';
import { PLATFORM_PROVIDERS } from './platform/platform.providers';
import { RouterModule } from '@angular/router';
import { QueryBuilder } from './components/query-builder/query-builder.component';
import { EnvironmentModel } from './models/environment-model';
import { AccountInfo } from './models/account-info';

@NgModule({
  declarations: [
    AppComponent,
    AuthCallbackComponent,
  ],
  imports: [
    BrowserModule,
    AppRoutingModule,
    RouterModule,
    ...HlmButtonImports,
    NgIcon,
    AngularSplitModule,
    FormsModule,
    ...HlmToasterImports,
    ReactiveFormsModule,
  ],
  providers: [
    provideSpartanHlm(),
    provideIcons({
      lucideArrowLeftRight, lucideChevronDown, lucideChevronRight, lucideChevronsUpDown, lucideCopy,
      lucideEllipsis, lucideFolderOpen, lucidePanelRight, lucidePlay, lucidePlus, lucideRefreshCw, lucideSave, lucideShare2, lucideTrash2, lucideX,
      lucideCircleAlert, lucideArrowUpDown, lucideBox, lucideDot, lucideFunnel, lucideLink2, lucideSettings2
    }),
    { provide: ACTIVE_ENVIRONMENT_MODEL, useValue: new BehaviorSubject<EnvironmentModel>(null) },
    { provide: ACTIVE_ACCOUNT_MODEL, useValue: new BehaviorSubject<AccountInfo>(null) },
    ...PLATFORM_PROVIDERS,
    { provide: HTTP_INTERCEPTORS, useClass: AuthHttpInterceptor, multi: true },
    provideHttpClient(withXhr(), withInterceptorsFromDi()),    
    ValidationService
  ],
  bootstrap: [AppComponent]
})
export class AppModule { }