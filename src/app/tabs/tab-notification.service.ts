import { Injectable, inject } from '@angular/core';
import { NotificationService } from '../services/notification.service';
import { TabActivity } from './tab-activity';
import { TabAttention, TabMark } from './tab-attention';

const ACTION_FAILED: TabMark = { kind: 'failed', reason: 'Action failed' };

/** The toasts of one tab. A hidden tab drops the good news and holds back the bad */
@Injectable()
export class TabNotificationService extends NotificationService {
  private readonly tab = inject(TabActivity);
  private readonly attention = inject(TabAttention);

  override showSuccess(message: string, action?: string, duration?: number): void {
    if (this.tab.active) {
      super.showSuccess(message, action, duration);
    }
  }

  override showInfo(message: string, action?: string, duration?: number): void {
    if (this.tab.active) {
      super.showInfo(message, action, duration);
    }
  }

  override showError(message: string, action?: string, duration?: number, onAction?: () => void, id?: string): void {
    this.attention.hold(ACTION_FAILED, () => super.showError(message, action, duration, onAction, id));
  }

  override showWarning(message: string, action?: string, duration?: number): void {
    this.attention.hold(ACTION_FAILED, () => super.showWarning(message, action, duration));
  }
}
