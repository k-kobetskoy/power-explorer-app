import { ComponentFixture, TestBed } from '@angular/core/testing';
import { BrnDialogRef } from '@spartan-ng/brain/dialog';
import { BehaviorSubject, NEVER, of } from 'rxjs';
import { EnvironmentModel } from 'src/app/models/environment-model';
import { ACTIVE_ACCOUNT_MODEL, ACTIVE_ENVIRONMENT_MODEL } from 'src/app/models/tokens';
import { EnvironmentDiscovery } from 'src/app/platform/environment-discovery';
import { DesktopAuthService } from 'src/app/services/desktop-auth.service';
import { NotificationService } from 'src/app/services/notification.service';
import { ConnectionsDesktopComponent } from './connections-desktop.component';

describe('ConnectionsDesktopComponent', () => {
  const environment = (name: string): EnvironmentModel => ({
    url: `https://${name}.crm.dynamics.com`,
    apiUrl: `https://${name}.crm.dynamics.com`,
    friendlyName: name,
    urlName: name
  });

  let authService: jasmine.SpyObj<DesktopAuthService>;
  let discovery: jasmine.SpyObj<EnvironmentDiscovery>;
  let dialogRef: jasmine.SpyObj<BrnDialogRef>;
  let fixture: ComponentFixture<ConnectionsDesktopComponent>;

  const element = () => fixture.nativeElement as HTMLElement;
  const button = (text: string) => Array.from(element().querySelectorAll('button'))
    .find(candidate => candidate.textContent.includes(text));

  async function open(): Promise<void> {
    fixture = TestBed.createComponent(ConnectionsDesktopComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  beforeEach(() => {
    authService = jasmine.createSpyObj<DesktopAuthService>('DesktopAuthService',
      ['updateActiveAccount', 'getEnvironments', 'setActiveEnvironment', 'removeEnvironment', 'signIn'],
      { connectSignInStarted$: NEVER });
    authService.getEnvironments.and.returnValue(of([environment('current'), environment('other')]));
    discovery = jasmine.createSpyObj<EnvironmentDiscovery>('EnvironmentDiscovery', ['discover']);
    discovery.discover.and.resolveTo({ success: false, loginRequired: true });
    dialogRef = jasmine.createSpyObj<BrnDialogRef>('BrnDialogRef', ['close']);

    TestBed.configureTestingModule({
      providers: [
        { provide: DesktopAuthService, useValue: authService },
        { provide: EnvironmentDiscovery, useValue: discovery },
        { provide: BrnDialogRef, useValue: dialogRef },
        { provide: NotificationService, useValue: jasmine.createSpyObj('NotificationService', ['showError']) },
        { provide: ACTIVE_ENVIRONMENT_MODEL, useValue: new BehaviorSubject(environment('current')) },
        { provide: ACTIVE_ACCOUNT_MODEL, useValue: new BehaviorSubject(null) }
      ]
    });
  });

  it('offers to sign in when there is no account, and no removal of the active environment', async () => {
    await open();

    expect(button('Sign in')).toBeDefined();
    expect(element().querySelector('[aria-label="Remove current"]')).toBeNull();
    expect(element().querySelector('[aria-label="Remove other"]')).not.toBeNull();
  });

  it('only closes on a click on the active environment', async () => {
    await open();

    button('current').click();

    expect(authService.setActiveEnvironment).not.toHaveBeenCalled();
    expect(dialogRef.close).toHaveBeenCalled();
  });

  it('connects on a click and stays open with the reason when that fails', async () => {
    authService.setActiveEnvironment.and.returnValue(of({ success: false, reason: 'access-denied', error: 'No access.' }));
    await open();

    button('other').click();
    fixture.detectChanges();

    expect(authService.setActiveEnvironment).toHaveBeenCalledOnceWith(environment('other'));
    expect(element().querySelector('[role="alert"]').textContent).toContain('No access.');
    expect(dialogRef.close).not.toHaveBeenCalled();
  });

  it('connects to a discovered environment with the four fields the app keeps', async () => {
    discovery.discover.and.resolveTo({
      success: true,
      environments: [{ ...environment('found'), id: 'id-1', uniqueName: 'unq1', region: 'EUR', enabled: true }]
    });
    authService.setActiveEnvironment.and.returnValue(of({ success: true }));
    await open();

    button('found').click();

    expect(authService.setActiveEnvironment).toHaveBeenCalledOnceWith(environment('found'));
    expect(dialogRef.close).toHaveBeenCalled();
  });

  it('asks for the list on every opening', async () => {
    await open();
    await open();

    expect(discovery.discover).toHaveBeenCalledTimes(2);
    expect(authService.getEnvironments).toHaveBeenCalledTimes(2);
  });
});
