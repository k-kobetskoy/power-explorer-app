import { Injectable } from '@angular/core';
import { BehaviorSubject, Observable, Subject, distinctUntilChanged } from 'rxjs';

/** A restored tab whose sign-in expired: it says so in a bar, and asks with a dialog only when the user runs the query */
@Injectable()
export class SignInState {
  private readonly needed = new BehaviorSubject(false);
  private readonly asked = new Subject<void>();

  readonly needed$: Observable<boolean> = this.needed.pipe(distinctUntilChanged());
  /** The user asked for something that needs the sign-in */
  readonly asked$: Observable<void> = this.asked.asObservable();

  get isNeeded(): boolean {
    return this.needed.value;
  }

  set(needed: boolean): void {
    this.needed.next(needed);
  }

  ask(): void {
    this.asked.next();
  }
}
