import { TestBed } from '@angular/core/testing';
import { SharedLink } from '../../../../shared/share-link';
import { SharedLinks } from '../shared-links';
import { ElectronSharedLinks } from './electron-shared-links';

describe('ElectronSharedLinks (PER-359)', () => {
  const link = (id: string): SharedLink => ({ id, key: 'ABEiM0RVZneImaq7zN3u_w' });
  let waiting: SharedLink[];
  let announce: () => void;

  beforeEach(() => {
    waiting = [];
    vi.stubGlobal('electron', {
      receive: (channel: string, listener: () => void) => {
        if (channel === 'shared-link') announce = listener;
      },
      sharedLinks: { take: async () => waiting.splice(0) }
    });
    TestBed.configureTestingModule({ providers: [{ provide: SharedLinks, useClass: ElectronSharedLinks }] });
  });

  afterEach(() => vi.unstubAllGlobals());

  it('takes the links that wait, and then each one the main process tells of', async () => {
    const received: string[] = [];
    waiting = [link('AAAAAAAA'), link('BBBBBBBB')];

    TestBed.inject(SharedLinks).links$.subscribe(taken => received.push(taken.id));
    await vi.waitFor(() => expect(received).toEqual(['AAAAAAAA', 'BBBBBBBB']));

    waiting = [link('CCCCCCCC')];
    announce();
    await vi.waitFor(() => expect(received).toEqual(['AAAAAAAA', 'BBBBBBBB', 'CCCCCCCC']));
  });
});
