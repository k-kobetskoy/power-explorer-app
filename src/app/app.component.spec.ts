import { NO_ERRORS_SCHEMA } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { AppComponent } from './app.component';
import { PlatformInfo } from './platform/platform-info';
import { UpdateInfo, Updater } from './platform/updater';
import { DesktopAuthService } from './services/desktop-auth.service';
import { ThemeService } from './services/theme.service';

describe('AppComponent', () => {
  let fixture: ComponentFixture<AppComponent>;
  let updateAvailable: (info: UpdateInfo) => void;

  beforeEach(() => {
    const updater = jasmine.createSpyObj<Updater>('Updater', ['checkForUpdates', 'onUpdateAvailable', 'onUpdateError']);
    updater.checkForUpdates.and.resolveTo();
    updater.onUpdateAvailable.and.callFake(callback => {
      updateAvailable = callback;
      return () => { };
    });
    updater.onUpdateError.and.returnValue(() => { });

    TestBed.configureTestingModule({
      declarations: [AppComponent],
      schemas: [NO_ERRORS_SCHEMA],
      providers: [
        { provide: Updater, useValue: updater },
        { provide: PlatformInfo, useValue: { kind: 'desktop', supportsUpdates: true, appReady: () => { } } },
        { provide: DesktopAuthService, useValue: jasmine.createSpyObj<DesktopAuthService>('DesktopAuthService', ['updateActiveAccount', 'updateActiveEnvironment']) },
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

    (notification().querySelector('.dismiss-btn') as HTMLButtonElement).click();
    fixture.detectChanges();

    expect(notification()).toBeNull();
  });
});
