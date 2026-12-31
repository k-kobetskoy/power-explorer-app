import { Injectable, OnDestroy, inject, signal } from '@angular/core';
import { LiveAnnouncer } from '@angular/cdk/a11y';
import { Subject, map, startWith, switchMap, timer } from 'rxjs';
import { NotificationService } from '../../../services/notification.service';
import { TabActivity } from '../../../tabs/tab-activity';

/** How long the footer says what was copied */
export const COPIED_MESSAGE_MS = 2000;

/** Writes to the clipboard and keeps what the footer of the result table says about it */
@Injectable()
export class CopyFeedback implements OnDestroy {
  private readonly announcer = inject(LiveAnnouncer);
  private readonly tab = inject(TabActivity);
  private readonly notifications = inject(NotificationService);

  /** What was just copied, null when there is nothing to say */
  readonly message = signal<string | null>(null);
  private readonly messages = new Subject<string | null>();
  private readonly subscription = this.messages.pipe(
    switchMap(message => message === null
      ? [null]
      : timer(COPIED_MESSAGE_MS).pipe(map(() => null), startWith(message)))
  ).subscribe(message => this.message.set(message));

  async write(text: string, done: string, failed: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      this.notifications.showError(failed);
      return;
    }
    this.copied(done);
  }

  /** For text that reached the clipboard another way */
  copied(done: string): void {
    this.messages.next(done);
    if (this.tab.active) {
      void this.announcer.announce(done, 'polite');
    }
  }

  clear(): void {
    this.messages.next(null);
  }

  ngOnDestroy(): void {
    this.subscription.unsubscribe();
  }
}
