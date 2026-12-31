import type { MockedObject } from 'vitest';
import { SessionStore } from 'src/app/services/session-store';
import { sessionOf } from 'src/app/services/session-store.testing';
import { NgZone } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { BrnDialogRef } from '@spartan-ng/brain/dialog';
import { HlmDialogService } from '@spartan-ng/helm/dialog';
import { BehaviorSubject, NEVER, Subject, defer, of } from 'rxjs';
import type { ConnectResult } from '../../../../../../shared/connect-environment';
import type { DiscoveryResult } from '../../../../../../shared/discovery';
import { EnvironmentModel } from 'src/app/models/environment-model';
import { EnvironmentDiscovery } from 'src/app/platform/environment-discovery';
import { SessionService } from 'src/app/services/session.service';
import { FIRST_SESSION_ID } from '../../../../../../shared/sessions';
import { NotificationService } from 'src/app/services/notification.service';
import { ConnectionsDesktopComponent } from './connections-desktop.component';

describe('ConnectionsDesktopComponent', () => {
  const environment = (name: string): EnvironmentModel => ({
    url: `https://${name}.crm.dynamics.com`,
    apiUrl: `https://${name}.crm.dynamics.com`,
    friendlyName: name,
    urlName: name
  });

  let authService: MockedObject<SessionService>;
  let discovery: MockedObject<EnvironmentDiscovery>;
  let dialogRef: MockedObject<BrnDialogRef>;
  let fixture: ComponentFixture<ConnectionsDesktopComponent>;

  const element = () => fixture.nativeElement as HTMLElement;
  const button = (text: string) => Array.from(element().querySelectorAll('button'))
    .find(candidate => candidate.textContent.includes(text))!;

  async function open(): Promise<void> {
    fixture = TestBed.createComponent(ConnectionsDesktopComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  beforeEach(() => {
    authService = {
      updateActiveAccount: vi.fn().mockName('SessionService.updateActiveAccount'),
      getEnvironments: vi.fn().mockName('SessionService.getEnvironments'),
      setActiveEnvironment: vi.fn().mockName('SessionService.setActiveEnvironment'),
      removeEnvironment: vi.fn().mockName('SessionService.removeEnvironment'),
      signIn: vi.fn().mockName('SessionService.signIn'),
      signInWithAnotherAccount: vi.fn().mockName('SessionService.signInWithAnotherAccount'),
      connectSignInStarted$: NEVER
    } as unknown as MockedObject<SessionService>;
    authService.getEnvironments.mockReturnValue(of([environment('current'), environment('other')]));
    discovery = {
      discover: vi.fn().mockName('EnvironmentDiscovery.discover')
    };
    discovery.discover.mockResolvedValue({ success: false, loginRequired: true });
    dialogRef = {
      close: vi.fn().mockName('BrnDialogRef.close')
    } as unknown as MockedObject<BrnDialogRef>;

    TestBed.configureTestingModule({
      providers: [
        { provide: SessionService, useValue: authService },
        { provide: EnvironmentDiscovery, useValue: discovery },
        { provide: BrnDialogRef, useValue: dialogRef },
        { provide: NotificationService, useValue: {
            showError: vi.fn().mockName('NotificationService.showError')
          } },
        { provide: SessionStore, useValue: sessionOf(environment('current')) }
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
    authService.setActiveEnvironment.mockReturnValue(of({ success: false, reason: 'access-denied', error: 'No access.' }));
    await open();

    button('other').click();
    fixture.detectChanges();

    expect(authService.setActiveEnvironment).toHaveBeenCalledExactlyOnceWith(environment('other'));
    expect(element().querySelector('[role="alert"]')!.textContent).toContain('No access.');
    expect(dialogRef.close).not.toHaveBeenCalled();
  });

  it('connects to a discovered environment with the four fields the app keeps', async () => {
    discovery.discover.mockResolvedValue({
      success: true,
      environments: [{ ...environment('found'), id: 'id-1', uniqueName: 'unq1', region: 'EUR', enabled: true }]
    });
    authService.setActiveEnvironment.mockReturnValue(of({ success: true }));
    await open();

    button('found').click();

    expect(authService.setActiveEnvironment).toHaveBeenCalledExactlyOnceWith(environment('found'));
    expect(dialogRef.close).toHaveBeenCalled();
  });

  it('shows an address per available environment and the rest on the chevron, which does not connect', async () => {
    discovery.discover.mockResolvedValue({
      success: true,
      environments: [{ ...environment('found'), id: 'id-1', uniqueName: 'unq1', region: 'EUR', enabled: true }]
    });
    await open();
    const chevron = () => element().querySelector<HTMLButtonElement>('[aria-label="Details of found"]')!;

    expect(element().textContent).toContain('https://found.crm.dynamics.com');
    expect(element().textContent).not.toContain('unq1');
    expect(chevron().getAttribute('aria-expanded')).toBe('false');

    chevron().click();
    fixture.detectChanges();

    expect(chevron().getAttribute('aria-expanded')).toBe('true');
    for (const detail of ['unq1', 'found', 'EUR', 'id-1']) {
      expect(element().querySelector('dl')!.textContent).toContain(detail);
    }
    expect(authService.setActiveEnvironment).not.toHaveBeenCalled();
    expect(dialogRef.close).not.toHaveBeenCalled();
  });

  it('finds an environment by a detail that is not shown', async () => {
    discovery.discover.mockResolvedValue({
      success: true,
      environments: [{ ...environment('found'), id: 'id-1', uniqueName: 'unq1', region: 'EUR', enabled: true }]
    });
    await open();

    fixture.componentInstance.search.setValue('unq1');
    fixture.detectChanges();
    expect(button('found')).toBeDefined();
    expect(element().textContent).toContain('No recent environments match the search');

    fixture.componentInstance.search.setValue('nothing like this');
    fixture.detectChanges();
    expect(element().textContent).toContain('No environments match the search');
  });

  it('asks for the list with the account of the session', async () => {
    await open();

    expect(discovery.discover).toHaveBeenCalledExactlyOnceWith(FIRST_SESSION_ID);
  });

  for (const [answer, method] of [
    [{ success: false, loginRequired: true }, 'signIn'],
    [{ success: false, signInMayHelp: true, error: 'refused' }, 'signInWithAnotherAccount']
  ] as const) {
    it(`signs in with ${method} when the list answers ${JSON.stringify(answer)}`, async () => {
      discovery.discover.mockResolvedValue(answer);
      authService[method].mockReturnValue(of({ success: false }));
      await open();

      button('Sign in')!.click();

      expect(authService[method]).toHaveBeenCalledTimes(1);
    });
  }

  it('asks for the list on every opening', async () => {
    await open();
    await open();

    expect(discovery.discover).toHaveBeenCalledTimes(2);
    expect(authService.getEnvironments).toHaveBeenCalledTimes(2);
  });
});

// Opened the way the app opens it: the dialog content around the window is OnPush, so a plain field
// that changes later is not rendered until something else marks the view
describe('ConnectionsDesktopComponent in its dialog', () => {
  const found = {
    url: 'https://found.crm.dynamics.com',
    apiUrl: 'https://found.crm.dynamics.com',
    friendlyName: 'Found environment',
    urlName: 'found',
    id: 'id-1',
    uniqueName: 'unq1',
    region: 'EUR',
    enabled: true
  };

  const nextTask = () => new Promise(resolve => setTimeout(resolve, 20));

  for (const where of ['inside', 'outside']) {
    it(`shows a list that arrives later, resolved ${where} the Angular zone, without a click`, async () => {
      let answer: (result: DiscoveryResult) => void;
      TestBed.configureTestingModule({
        providers: [
          {
            provide: SessionService, useValue: {
              connectSignInStarted$: NEVER, updateActiveAccount: () => { }, getEnvironments: () => of([])
            }
          },
          { provide: EnvironmentDiscovery, useValue: { discover: () => new Promise<DiscoveryResult>(resolve => answer = resolve) } },
          { provide: NotificationService, useValue: {} },
          { provide: SessionStore, useValue: sessionOf(null) }
        ]
      });
      const zone = TestBed.inject(NgZone);
      const dialog = zone.run(() => TestBed.inject(HlmDialogService).open(ConnectionsDesktopComponent));
      TestBed.tick();
      await nextTask();
      expect(document.body.textContent).toContain('Loading environments');

      const resolve = () => answer({ success: true, environments: [found] });
      if (where === 'inside') {
        zone.run(resolve);
      } else {
        zone.runOutsideAngular(resolve);
      }
      await nextTask();
      await nextTask();

      const text = document.body.textContent;
      dialog.close();
      expect(text).toContain('Found environment');
      expect(text).not.toContain('Loading environments');
    });
  }

  it('shows late answers to connect, sign-in and removal without another click', async () => {
    const signInStarted = new Subject<void>();
    const connected = new Subject<ConnectResult>();
    const signedIn = new Subject<{ success: boolean, error?: string }>();
    const removed = new Subject<void>();
    let saved = [{ ...found, friendlyName: 'Saved environment' }];
    TestBed.configureTestingModule({
      providers: [
        {
          provide: SessionService, useValue: {
            connectSignInStarted$: signInStarted, updateActiveAccount: () => { },
            getEnvironments: () => defer(() => of(saved)),
            setActiveEnvironment: () => connected, signIn: () => signedIn, removeEnvironment: () => removed
          }
        },
        { provide: EnvironmentDiscovery, useValue: { discover: async () => ({ success: false, loginRequired: true }) } },
        { provide: NotificationService, useValue: {} },
        { provide: SessionStore, useValue: sessionOf(null) }
      ]
    });
    const zone = TestBed.inject(NgZone);
    const dialog = zone.run(() => TestBed.inject(HlmDialogService).open(ConnectionsDesktopComponent));
    const click = (selector: string, text = '') => Array.from(document.body.querySelectorAll<HTMLButtonElement>(selector))
      .find(candidate => candidate.textContent.includes(text))!.click();
    // As a platform answer would arrive: later, and with nothing telling Angular about it
    const later = async (answer: () => void) => {
      await nextTask();
      zone.runOutsideAngular(answer);
      await nextTask();
      return document.body.textContent;
    };
    TestBed.tick();
    await nextTask();

    click('button', 'Saved environment');
    expect(await later(() => signInStarted.next())).toContain('Waiting for sign-in in the browser');
    expect(await later(() => connected.next({ success: false, error: 'No access.' }))).toContain('No access.');

    click('button', 'Sign in');
    expect(await later(() => signedIn.next({ success: false, error: 'Window closed.' }))).toContain('Window closed.');

    click('[aria-label="Remove Saved environment"]');
    saved = [];
    const text = await later(() => removed.next());
    dialog.close();
    expect(text).not.toContain('Saved environment');
  });
});
