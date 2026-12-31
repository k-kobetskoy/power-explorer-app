import { TestBed } from '@angular/core/testing';
import { HlmDialogService } from '@spartan-ng/helm/dialog';
import { BehaviorSubject, Subject } from 'rxjs';
import { SharedForOffer, SharedForState } from './shared-for';
import { SharedQueryStripComponent } from './shared-query-strip.component';

describe('SharedQueryStripComponent (PER-359)', () => {
  let offer$: BehaviorSubject<SharedForOffer | null>;
  let closed$: Subject<void>;
  let lost: number;

  function open() {
    offer$ = new BehaviorSubject<SharedForOffer | null>({ host: 'globaldisco.crm.dynamics.com', connected: false });
    closed$ = new Subject<void>();
    lost = 0;
    TestBed.configureTestingModule({
      providers: [
        { provide: SharedForState, useValue: { offer$, clear: () => offer$.next(null) } },
        { provide: HlmDialogService, useValue: { open: () => ({ closed$ }) } }
      ]
    });
    const component = TestBed.createComponent(SharedQueryStripComponent);
    component.componentInstance.focusLost.subscribe(() => lost++);
    component.detectChanges();
    const button = (name: string) =>
      (component.nativeElement as HTMLElement).querySelector<HTMLButtonElement>(`[aria-label="${name}"]`)!;
    return { component, button };
  }

  it('gives up the focus when the row goes away from under it', () => {
    const { button } = open();

    button('Hide').focus();
    button('Hide').click();

    expect(lost).toBe(1);
  });

  it('leaves the focus alone when the user works elsewhere', () => {
    open();
    const elsewhere = document.body.appendChild(document.createElement('input'));
    elsewhere.focus();

    offer$.next(null);

    expect(lost).toBe(0);
    elsewhere.remove();
  });

  it('waits for the dialog that it opened, and then gives up the focus', () => {
    const { component, button } = open();
    button('Connect to an environment').focus();
    button('Connect to an environment').click();

    offer$.next(null);
    component.detectChanges();
    expect(lost).toBe(0);

    closed$.next();
    expect(lost).toBe(1);
  });

  it('keeps the focus on its button when the dialog changes nothing', () => {
    const { button } = open();
    button('Connect to an environment').focus();
    button('Connect to an environment').click();

    closed$.next();

    expect(lost).toBe(0);
  });
});
