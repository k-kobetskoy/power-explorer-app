import { Injectable, NgZone } from '@angular/core';
import { Updater, UpdateInfo } from '../updater';
import { getElectronApi } from './electron-api';

@Injectable()
export class ElectronUpdater extends Updater {
  constructor(private ngZone: NgZone) {
    super();
  }

  checkForUpdates(): Promise<any> {
    const updater = getElectronApi()?.updater;
    return updater
      ? updater.checkForUpdates()
      : Promise.reject({ success: false, error: 'Updates not available in web environment' });
  }

  onUpdateAvailable(callback: (info: UpdateInfo) => void): () => void {
    return getElectronApi()?.updater?.onUpdateAvailable((info: UpdateInfo) => this.ngZone.run(() => callback(info))) ?? (() => { });
  }

  onUpdateError(callback: (error: string) => void): () => void {
    return getElectronApi()?.updater?.onUpdateError((error: string) => this.ngZone.run(() => callback(error))) ?? (() => { });
  }
}
