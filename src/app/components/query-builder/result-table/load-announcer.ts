import { Injectable, inject } from '@angular/core';
import { LiveAnnouncer } from '@angular/cdk/a11y';
import { TabActivity } from '../../../tabs/tab-activity';
import { ExecutionState } from '../services/xml-executor.service';
import { CUT_OFF_NOTICE, LOADING_ALL, STOPPED_BEFORE_ROWS, allLoaded, loadedSoFar, pausedAt, stoppedAt } from './result-messages';

/** While Load all runs, the count is told no more often than this */
export const PROGRESS_ANNOUNCE_INTERVAL_MS = 10000;

/** Tells a screen reader how the loading of rows goes; only the tab on screen speaks */
@Injectable()
export class LoadAnnouncer {
  private readonly announcer = inject(LiveAnnouncer);
  private readonly tab = inject(TabActivity);
  private loadingAll = false;
  private toldAt = 0;

  follow(state: ExecutionState): void {
    const message = this.messageFor(state);
    this.loadingAll = state.status === 'rows' && !!state.isLoadingAll;

    if (message && this.tab.active) {
      void this.announcer.announce(message, 'polite');
    }
  }

  private messageFor(state: ExecutionState): string | null {
    if (state.status === 'stopped') {
      return STOPPED_BEFORE_ROWS;
    }
    if (state.status !== 'rows') {
      return null;
    }
    if (state.isLoadingAll) {
      return this.progressMessage(state.continuation!.receivedRows.length);
    }

    if (state.isCutOff) {
      return CUT_OFF_NOTICE;
    }

    const count = state.result.rows.length;
    if (state.isStopped) {
      return stoppedAt(count);
    }
    if (state.isPaused) {
      return pausedAt(count);
    }
    if (this.loadingAll && !state.continuation && !state.loadMoreError) {
      return allLoaded(count);
    }
    return null;
  }

  private progressMessage(count: number): string | null {
    const now = performance.now();
    if (this.loadingAll && now - this.toldAt < PROGRESS_ANNOUNCE_INTERVAL_MS) {
      return null;
    }

    this.toldAt = now;
    return this.loadingAll ? loadedSoFar(count) : LOADING_ALL;
  }
}
