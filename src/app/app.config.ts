import { ApplicationConfig, provideZoneChangeDetection } from '@angular/core';
import { provideHttpClient, withInterceptors, withXhr } from '@angular/common/http';
import { provideRouter } from '@angular/router';
import { provideSpartanHlm } from '@spartan-ng/helm/utils';
import { provideIcons } from '@ng-icons/core';
import { lucideArrowLeftRight, lucideArrowUpDown, lucideBox, lucideChevronDown, lucideChevronRight, lucideChevronsUpDown, lucideCircleAlert, lucideCopy, lucideDot, lucideEllipsis, lucideFolderOpen, lucideFunnel, lucideLink2, lucidePanelRight, lucidePlay, lucidePlus, lucideRefreshCw, lucideSave, lucideSettings2, lucideShare2, lucideTrash2, lucideX } from '@ng-icons/lucide';
import { BehaviorSubject } from 'rxjs';
import { routes } from './app.routes';
import { ACTIVE_ACCOUNT_MODEL, ACTIVE_ENVIRONMENT_MODEL } from './models/tokens';
import { authHttpInterceptor } from './services/auth-http-interceptor.service';
import { PLATFORM_PROVIDERS } from './platform/platform.providers';
import { EnvironmentModel } from './models/environment-model';
import { AccountInfo } from './models/account-info';

export const appConfig: ApplicationConfig = {
  providers: [
    provideZoneChangeDetection(),
    provideRouter(routes),
    provideHttpClient(withXhr(), withInterceptors([authHttpInterceptor])),
    provideSpartanHlm(),
    provideIcons({
      lucideArrowLeftRight, lucideChevronDown, lucideChevronRight, lucideChevronsUpDown, lucideCopy,
      lucideEllipsis, lucideFolderOpen, lucidePanelRight, lucidePlay, lucidePlus, lucideRefreshCw, lucideSave, lucideShare2, lucideTrash2, lucideX,
      lucideCircleAlert, lucideArrowUpDown, lucideBox, lucideDot, lucideFunnel, lucideLink2, lucideSettings2
    }),
    { provide: ACTIVE_ENVIRONMENT_MODEL, useValue: new BehaviorSubject<EnvironmentModel>(null) },
    { provide: ACTIVE_ACCOUNT_MODEL, useValue: new BehaviorSubject<AccountInfo>(null) },
    ...PLATFORM_PROVIDERS,
  ]
};
