import { HttpErrorResponse } from '@angular/common/http';

/** The answer of the server to a failed request. Without one, a short text: the text of Angular holds the address. */
export function requestErrorText(error: unknown): string {
  if (error instanceof HttpErrorResponse) {
    return error.error?.error?.message
      || (error.status ? `The request failed with HTTP ${error.status}.` : 'The server did not answer.');
  }
  return (error as Error)?.message || 'Unknown error';
}
