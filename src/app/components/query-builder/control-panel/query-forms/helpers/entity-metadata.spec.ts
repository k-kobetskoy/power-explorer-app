import { BehaviorSubject, Observable, Subject, of, throwError } from 'rxjs';
import { listOrEmpty$ } from './entity-metadata';

describe('listOrEmpty$', () => {
  beforeEach(() => vi.spyOn(console, 'error').mockReturnValue(undefined));

  it('shows the empty value and turns the spinner off when the load fails, and loads again on a change', () => {
    const retryOn$ = new Subject<void>();
    const loading$ = new BehaviorSubject(true);
    let calls = 0;
    const load = () => ++calls === 1 ? throwError(() => new Error('boom')) : of(['account']);
    const shown: string[][] = [];

    listOrEmpty$(load as () => Observable<string[]>, { empty: [], loading$, retryOn$ }, 'of test').subscribe(list => shown.push(list));

    expect(shown).toEqual([[]]);
    expect(loading$.value).toBe(false);
    expect(calls).toBe(1);

    retryOn$.next();

    expect(calls).toBe(2);
    expect(shown).toEqual([[], ['account']]);
  });

  it('does not load again without a change', () => {
    const retryOn$ = new Subject<void>();
    let calls = 0;

    listOrEmpty$(() => { calls++; return throwError(() => new Error('boom')); }, { empty: [], retryOn$ }, 'of test').subscribe();

    expect(calls).toBe(1);
  });
});
