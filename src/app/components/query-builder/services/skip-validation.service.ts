import { Injectable } from '@angular/core';
import { BehaviorSubject, Observable } from 'rxjs';

/**
 * The "Skip validation" switch of the button block. While it is on, validation errors do not block Execute,
 * Parse keeps attributes FetchXML does not know instead of refusing them, and the editor shows such an attribute
 * as a warning. Validation itself keeps running. Off at every start: it is not saved.
 */
@Injectable({ providedIn: 'root' })
export class SkipValidationService {
  private readonly skip$ = new BehaviorSubject<boolean>(false);

  get value(): boolean {
    return this.skip$.value;
  }

  get changes$(): Observable<boolean> {
    return this.skip$.asObservable();
  }

  set(skip: boolean): void {
    this.skip$.next(skip);
  }
}
