import { Injectable } from '@angular/core';
import { HlmDialogService } from '@spartan-ng/helm/dialog';
import { Observable, take } from 'rxjs';
import { ErrorDialogComponent } from '../components/error-dialog/error-dialog.component';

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
}

@Injectable({
  providedIn: 'root'
})
export class ErrorDialogService {
  constructor(private dialog: HlmDialogService) {}

  showError(data: ErrorDialogData): ErrorDialogRef {
    const context: ErrorDialogData = {
      title: data.title || 'Error',
      message: data.message || 'An error occurred',
      details: data.details || '',
      actionLabel: data.actionLabel
    };

    const dialogRef = this.dialog.open<boolean, ErrorDialogData>(ErrorDialogComponent, {
      context,
      contentClass: 'sm:max-w-[400px]',
      showCloseButton: false
    });

    return { afterClosed: () => dialogRef.closed$.pipe(take(1)) };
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