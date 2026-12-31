import { BehaviorSubject, NEVER, of } from 'rxjs';
import { columnsSignInText$, emptyListReason$, waitsForSignIn$ } from './empty-list-reason';

describe('empty list reason with an expired sign-in', () => {
  function latest<T>(source$: { subscribe(next: (value: T) => void): unknown }): { value: T | undefined } {
    const seen: { value: T | undefined } = { value: undefined };
    source$.subscribe(value => seen.value = value);
    return seen;
  }

  it('asks for the sign-in while the list has not arrived', () => {
    const waits = latest<boolean>(waitsForSignIn$(of(true), NEVER));

    expect(waits.value).toBe(true);
  });

  it('uses a list that arrived before the sign-in expired', () => {
    const signInNeeded$ = new BehaviorSubject(false);
    const waits = latest<boolean>(waitsForSignIn$(signInNeeded$, of(['account'])));
    signInNeeded$.next(true);

    expect(waits.value).toBe(false);
  });

  it('says the reason before a load in progress or a failed load, and after a missing environment', () => {
    const hasEnvironment$ = new BehaviorSubject(true);
    const reason = latest<string>(emptyListReason$(hasEnvironment$, of(true), of(true), of(true)));

    expect(reason.value).toBe('sign-in');
    hasEnvironment$.next(false);
    expect(reason.value).toBe('no-environment');
  });

  it('says for columns that they need the sign-in, and nothing without that need', () => {
    const signInNeeded$ = new BehaviorSubject(true);
    const text = latest<string>(columnsSignInText$(signInNeeded$, of([])));

    expect(text.value).toBe('Sign in to load the columns.');
    signInNeeded$.next(false);
    expect(text.value).toBe('');
  });
});
