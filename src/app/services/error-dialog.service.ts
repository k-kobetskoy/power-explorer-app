import { Injectable, inject } from '@angular/core';
import { HlmDialogService } from '@spartan-ng/helm/dialog';
import { AsyncSubject, Observable, take } from 'rxjs';
import { ErrorDialogComponent } from '../components/error-dialog/error-dialog.component';
import { TabAttention, TabMark } from '../tabs/tab-attention';

export interface ErrorDialogData {
  title: string;
  message: string;
  details?: string;
  /** Adds a second button; the dialog then closes with true when it is pressed. */
  actionLabel?: string;
}

/** What the caller of showError can wait for: true when the action button was pressed. */
export interface ErrorDialogRef {
  afterClosed(): Observable<boolean | undefined>;
  /** Closes the dialog, or drops it when a hidden tab has not shown it yet */
  dismiss(): void;
}

const QUERY_FAILED: TabMark = { kind: 'failed', reason: 'Query failed' };

@Injectable()
export class ErrorDialogService {
  private readonly attention = inject(TabAttention);

  constructor(private dialog: HlmDialogService) {}

  /** `mark` is what the tab is marked with while it is hidden and the dialog waits */
  showError(data: ErrorDialogData, mark: TabMark = QUERY_FAILED): ErrorDialogRef {
    const context: ErrorDialogData = {
      title: data.title || 'Error',
      message: data.message || 'An error occurred',
      details: data.details || '',
      actionLabel: data.actionLabel
    };

    const closed = new AsyncSubject<boolean | undefined>();
    const finish = (result: boolean | undefined) => {
      closed.next(result);
      closed.complete();
    };
    let dialogRef: { close(): void } | undefined;

    const drop = this.attention.hold(mark, () => {
      const opened = this.dialog.open<boolean, ErrorDialogData>(ErrorDialogComponent, {
        context,
        contentClass: 'sm:max-w-[400px]',
        showCloseButton: false
      });
      dialogRef = opened;
      opened.closed$.pipe(take(1)).subscribe(finish);
      return closed;
    });

    return {
      afterClosed: () => closed,
      dismiss: () => {
        if (dialogRef) {
          dialogRef.close();
        } else {
          drop();
          finish(undefined);
        }
      }
    };
  }

  showHttpError(error: any): void {
    if (!error) {
      this.showError({
        title: 'Error',
        message: 'An unknown error occurred'
      });
      return;
    }

    let errorMessage = 'An error occurred';
    let errorDetails = '';

    // Handle standard HTTP error response
    if (error.error?.message) {
      errorMessage = error.error.message;
    }

    // Handle detailed error information
    if (error.error?.error?.message) {
      errorMessage = error.error.error.message;
    }

    // Add additional error details if available
    if (error.error?.error?.code) {
      errorDetails = `Error code: ${error.error.error.code}`;
    }

    this.showError({
      title: 'Request Failed',
      message: errorMessage,
      details: errorDetails
    });
  }
} 