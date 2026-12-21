import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { AppComponent } from './app.component';
import { PlatformInfo } from './platform/platform-info';
import { UpdateInfo, Updater } from './platform/updater';
import { SessionService } from './services/session.service';
import { ThemeService } from './services/theme.service';

describe('AppComponent', () => {
  let fixture: ComponentFixture<AppComponent>;
  let updateAvailable: (info: UpdateInfo) => void;

  beforeEach(() => {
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

    TestBed.configureTestingModule({
      imports: [AppComponent],
      providers: [
        provideRouter([]),
        { provide: Updater, useValue: updater },
        { provide: PlatformInfo, useValue: { kind: 'desktop', supportsUpdates: true, appReady: () => { } } },
        { provide: SessionService, useValue: {
            updateActiveAccount: vi.fn().mockName('SessionService.updateActiveAccount'),
            updateActiveEnvironment: vi.fn().mockName('SessionService.updateActiveEnvironment')
          } },
        { provide: ThemeService, useValue: { resolvedTheme$: of('light') } }
      ]
    });
    fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();
  });

  const notification = () => (fixture.nativeElement as HTMLElement).querySelector('.update-notification');

  it('shows the update notification after the updater calls back, and hides it when dismissed', () => {
    expect(notification()).toBeNull();

    updateAvailable({ version: '9.9.9' });
    fixture.detectChanges();

    expect(notification()?.textContent).toContain('Version 9.9.9');

    (notification()!.querySelector('.dismiss-btn') as HTMLButtonElement).click();
    fixture.detectChanges();

    expect(notification()).toBeNull();
  });
});
