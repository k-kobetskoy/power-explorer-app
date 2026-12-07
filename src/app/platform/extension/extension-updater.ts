import { Injectable } from '@angular/core';
import { Updater } from '../updater';

/** The browser updates extensions by itself */
@Injectable()
export class ExtensionUpdater extends Updater {
  checkForUpdates(): Promise<any> {
    return Promise.resolve();
  }

  onUpdateAvailable(): () => void {
    return () => { };
  }

  onUpdateError(): () => void {
    return () => { };
  }
}
