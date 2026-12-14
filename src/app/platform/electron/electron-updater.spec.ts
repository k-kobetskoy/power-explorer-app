import { NgZone } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ElectronUpdater } from './electron-updater';

declare const Zone: any;

describe('ElectronUpdater', () => {
  let available: (info: any) => void;
  let failed: (error: string) => void;
  let updater: ElectronUpdater;

  beforeEach(() => {
    (window as any).electron = {
      updater: {
        onUpdateAvailable: (cb: any) => { available = cb; return () => { }; },
        onUpdateError: (cb: any) => { failed = cb; return () => { }; },
      },
    };
    TestBed.configureTestingModule({ providers: [ElectronUpdater] });
    updater = TestBed.inject(ElectronUpdater);
  });

  afterEach(() => delete (window as any).electron);

  it('runs the update-available callback inside the Angular zone', () => {
    let inZone = false;
    updater.onUpdateAvailable(() => { inZone = NgZone.isInAngularZone(); });
    Zone.root.run(() => available({ version: '1.0.0' }));
    expect(inZone).toBeTrue();
  });

  it('runs the update-error callback inside the Angular zone', () => {
    let inZone = false;
    updater.onUpdateError(() => { inZone = NgZone.isInAngularZone(); });
    Zone.root.run(() => failed('boom'));
    expect(inZone).toBeTrue();
  });
});
