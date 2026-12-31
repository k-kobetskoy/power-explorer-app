import { Injectable, NgZone, inject } from '@angular/core';
import { Observable } from 'rxjs';
import type { SharedLink } from '../../../../shared/share-link';
import { SharedLinks } from '../shared-links';
import { getElectronApi } from './electron-api';

/** The main process keeps the links until the window asks for them, also those that came before it was there */
@Injectable()
export class ElectronSharedLinks extends SharedLinks {
  private readonly zone = inject(NgZone);

  readonly links$ = new Observable<SharedLink>(subscriber => {
    const api = getElectronApi();
    if (!api) return;

    const take = () => api.sharedLinks.take()
      .then(links => this.zone.run(() => links.forEach(link => subscriber.next(link))));
    // The bridge cannot stop listening; the app subscribes once, for as long as it runs
    api.receive('shared-link', () => void take());
    void take();
  });
}
