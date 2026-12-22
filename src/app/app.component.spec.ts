import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { RELEASES_PAGE_URL } from '../../shared/desktop-platform';
import { AppComponent } from './app.component';
import { ExternalLinks } from './platform/external-links';
import { PlatformInfo } from './platform/platform-info';
import { UpdateInfo, Updater } from './platform/updater';
import { SessionService } from './services/session.service';
import { ThemeService } from './services/theme.service';

describe('AppComponent', () => {
  let fixture: ComponentFixture<AppComponent>;
  let updateAvailable: (info: UpdateInfo) => void;
  let openLink: ReturnType<typeof vi.fn>;

  function createComponent(manualUpdates: boolean): void {
    const updater = {
      checkForUpdates: vi.fn().mockName('Updater.checkForUpdates'),
      onUpdateAvailable: vi.fn().mockName('Updater.onUpdateAvailable'),
      onUpdateError: vi.fn().mockName('Updater.onUpdateError')
    };
    updater.checkForUpdates.mockResolvedValue(undefined);
    updater.onUpdateAvailable.mockImplementation(callback => {
      updateAvailable = callback;
      return () => { };
    });
    updater.onUpdateError.mockReturnValue(() => { });
    openLink = vi.fn().mockName('ExternalLinks.open');

    TestBed.configureTestingModule({
      imports: [AppComponent],
      providers: [
        provideRouter([]),
        { provide: Updater, useValue: updater },
        { provide: ExternalLinks, useValue: { open: openLink } },
        { provide: PlatformInfo, useValue: { kind: 'desktop', supportsUpdates: true, manualUpdates, appReady: () => { } } },
        { provide: SessionService, useValue: {
            updateActiveAccount: vi.fn().mockName('SessionService.updateActiveAccount'),
            updateActiveEnvironment: vi.fn().mockName('SessionService.updateActiveEnvironment')
          } },
        { provide: ThemeService, useValue: { resolvedTheme$: of('light') } }
      ]
    });
    fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();
  }

  const notification = () => (fixture.nativeElement as HTMLElement).querySelector('.update-notification');

  it('shows the update notification after the updater calls back, and hides it when dismissed', () => {
    createComponent(false);
    expect(notification()).toBeNull();

    updateAvailable({ version: '9.9.9' });
    fixture.detectChanges();

    expect(notification()?.textContent).toContain('Version 9.9.9');
    expect(notification()?.textContent).toContain('will be installed when you close the app');
    expect(notification()?.querySelector('.update-link')).toBeNull();

    (notification()!.querySelector('.dismiss-btn') as HTMLButtonElement).click();
    fixture.detectChanges();

    expect(notification()).toBeNull();
  });

  it('tells a manual-update platform that the version is available and opens the release page from a link', () => {
    createComponent(true);

    updateAvailable({ version: '9.9.9' });
    fixture.detectChanges();

    expect(notification()?.textContent).toContain('Version 9.9.9 is available');
    expect(notification()?.textContent).not.toContain('will be installed');

    (notification()!.querySelector('.update-link') as HTMLButtonElement).click();

    expect(openLink).toHaveBeenCalledWith(RELEASES_PAGE_URL);
  });
});
