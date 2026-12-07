import { ComponentFixture, TestBed } from '@angular/core/testing';
import { BrnDialogRef } from '@spartan-ng/brain/dialog';
import { BehaviorSubject, of, Subject } from 'rxjs';
import { EnvironmentModel } from 'src/app/models/environment-model';
import { ACTIVE_ACCOUNT_MODEL, ACTIVE_ENVIRONMENT_MODEL } from 'src/app/models/tokens';
import { ConnectStage } from 'src/app/platform/connection-store';
import { DesktopAuthService } from 'src/app/services/desktop-auth.service';
import { NotificationService } from 'src/app/services/notification.service';
import { ConnectionsDesktopComponent } from './connections-desktop.component';

describe('ConnectionsDesktopComponent connecting state', () => {
  const environment: EnvironmentModel = {
    url: 'https://org.crm.dynamics.com',
    apiUrl: 'https://org.api.crm.dynamics.com',
    friendlyName: 'Test',
    urlName: 'org'
  };

  let stage$: Subject<ConnectStage>;
  let result$: Subject<boolean>;
  let dialogRef: jasmine.SpyObj<BrnDialogRef>;
  let setActiveEnvironment: jasmine.Spy;
  let fixture: ComponentFixture<ConnectionsDesktopComponent>;

  beforeEach(() => {
    stage$ = new Subject<ConnectStage>();
    result$ = new Subject<boolean>();
    dialogRef = jasmine.createSpyObj<BrnDialogRef>('BrnDialogRef', ['close']);
    setActiveEnvironment = jasmine.createSpy('setActiveEnvironment').and.returnValue(result$);

    TestBed.configureTestingModule({
      providers: [
        { provide: BrnDialogRef, useValue: dialogRef },
        { provide: DesktopAuthService, useValue: { getEnvironments: () => of([environment]), setActiveEnvironment, connectStage$: stage$ } },
        { provide: NotificationService, useValue: jasmine.createSpyObj('NotificationService', ['showSuccess', 'showError', 'showInfo']) },
        { provide: ACTIVE_ENVIRONMENT_MODEL, useValue: new BehaviorSubject<EnvironmentModel>(null) },
        { provide: ACTIVE_ACCOUNT_MODEL, useValue: new BehaviorSubject(null) }
      ]
    });
    fixture = TestBed.createComponent(ConnectionsDesktopComponent);
    fixture.detectChanges();
    fixture.nativeElement.querySelector('.custom-list-item').click();
    fixture.detectChanges();
  });

  const button = (): HTMLButtonElement => fixture.nativeElement.querySelector('button');
  const spinner = () => button().querySelector('hlm-spinner');
  const status = (): string => fixture.nativeElement.querySelector('p[role="status"]')?.textContent.trim() ?? null;

  const connect = () => {
    button().click();
    fixture.detectChanges();
  };

  const report = (stage: ConnectStage) => {
    stage$.next(stage);
    fixture.detectChanges();
  };

  const finish = (success: boolean) => {
    result$.next(success);
    result$.complete();
    fixture.detectChanges();
  };

  it('disables Connect and shows a spinner while connecting', () => {
    connect();
    connect();

    expect(setActiveEnvironment).toHaveBeenCalledOnceWith(environment);
    expect(button().disabled).toBeTrue();
    expect(button().textContent.trim()).toBe('Connecting…');
    expect(spinner()).not.toBeNull();
  });

  it('shows the stage the connect has reached', () => {
    connect();

    report('checking');
    expect(status()).toBe('Checking saved sign-in…');

    report('waiting-for-browser');
    expect(status()).toBe('Finish signing in in your browser…');
  });

  it('enables Connect again and stays open after a failure', () => {
    connect();
    report('waiting-for-browser');

    report('failed');
    finish(false);

    expect(button().disabled).toBeFalse();
    expect(button().textContent.trim()).toBe('Connect');
    expect(spinner()).toBeNull();
    expect(status()).toBeNull();
    expect(dialogRef.close).not.toHaveBeenCalled();
  });

  it('closes after a successful connect', () => {
    connect();
    finish(true);

    expect(dialogRef.close).toHaveBeenCalled();
  });

  it('ignores stages of a connect it did not start', () => {
    report('waiting-for-browser');

    expect(status()).toBeNull();
    expect(button().disabled).toBeFalse();
  });
});
