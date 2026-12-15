import { ApplicationConfig, provideZoneChangeDetection } from '@angular/core';
import { provideHttpClient, withInterceptors, withXhr } from '@angular/common/http';
import { provideRouter } from '@angular/router';
import { provideSpartanHlm } from '@spartan-ng/helm/utils';
import { provideIcons } from '@ng-icons/core';
import { lucideArrowLeftRight, lucideArrowUpDown, lucideBox, lucideChevronDown, lucideChevronRight, lucideChevronsUpDown, lucideCopy, lucideDot, lucideEllipsis, lucideFunnel, lucideLink2, lucidePanelRight, lucidePlay, lucidePlus, lucideRefreshCw, lucideSettings2, lucideTrash2, lucideX } from '@ng-icons/lucide';
import { STATUS_ICONS } from './components/shared/status-icons';
import { routes } from './app.routes';
import { authHttpInterceptor } from './services/auth-http-interceptor.service';
import { PLATFORM_PROVIDERS } from './platform/platform.providers';

export const appConfig: ApplicationConfig = {
  providers: [
    provideZoneChangeDetection(),
    provideRouter(routes),
    provideHttpClient(withXhr(), withInterceptors([authHttpInterceptor])),
    provideSpartanHlm(),
    provideIcons({
      lucideArrowLeftRight, lucideChevronDown, lucideChevronRight, lucideChevronsUpDown, lucideCopy,
      lucideEllipsis, lucidePanelRight, lucidePlay, lucidePlus, lucideRefreshCw, lucideTrash2, lucideX,
      lucideArrowUpDown, lucideBox, lucideDot, lucideFunnel, lucideLink2, lucideSettings2, ...STATUS_ICONS
    }),
    ...PLATFORM_PROVIDERS,
  ]
};
