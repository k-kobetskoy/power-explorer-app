import { Injectable } from '@angular/core';
import { Updater, UpdateInfo } from '../updater';
import { getElectronApi } from './electron-api';

@Injectable()
export class ElectronUpdater extends Updater {
  checkForUpdates(): Promise<any> {
    const updater = getElectronApi()?.updater;
    return updater
      ? updater.checkForUpdates()
      : Promise.reject({ success: false, error: 'Updates not available in web environment' });
  }

  onUpdateAvailable(callback: (info: UpdateInfo) => void): () => void {
    return getElectronApi()?.updater?.onUpdateAvailable(callback) ?? (() => { });
  }

  onUpdateError(callback: (error: string) => void): () => void {
    return getElectronApi()?.updater?.onUpdateError(callback) ?? (() => { });
  }
}
