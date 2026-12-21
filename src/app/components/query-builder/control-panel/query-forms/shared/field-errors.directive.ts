import { DestroyRef, Directive, DoCheck, ElementRef, Input, OnChanges, Renderer2, SimpleChanges, afterEveryRender, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subscription } from 'rxjs';
import { FieldErrorState } from './form-errors';

/** The control of a field: the input, the trigger of a select or the box of a checkbox. */
const CONTROL_SELECTOR = 'input:not([type=hidden]), [data-slot=select-trigger], [role=checkbox]';

/**
 * Ties the host (a floating field, or a row with a checkbox) to the error state of its field: it tells the state
 * when the user leaves or types, and marks the control invalid (`aria-invalid`, `aria-describedby`) while the
 * field shows an error. The red outline comes from the `fl-invalid` class (forms-styles.css).
 * The clear button counts as typing: an error that waits for the user to leave is hidden, one that shows at once stays.
 */
@Directive({
  selector: '[appFieldErrors]',
  host: {
    '(focusout)': 'onFocusOut($event)',
    '(keydown.enter)': 'state?.enter()',
    '(input)': 'state?.typing()',
    '(click)': 'onClick($event)'
  }
})
export class FieldErrorsDirective implements OnChanges, DoCheck {
  @Input('appFieldErrors') state: FieldErrorState | null = null;
  /** The id of a hint under the field (not an error). It stays in `aria-describedby` while it is set. Optional. */
  @Input() appFieldHint: string | null = null;
  /** False when the field is one part of a group that decides itself when the user has left (it calls `state.leave`). Default true. */
  @Input() appFieldLeaves = true;
  /** Marks the field invalid or not whatever the message says. For one field of a pair under one error. Null: follow the message. */
  @Input() appFieldInvalid: boolean | null = null;

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly renderer = inject(Renderer2);
  private readonly destroyRef = inject(DestroyRef);
  private subscription: Subscription | null = null;
  private warningSubscription: Subscription | null = null;
  private message = '';
  private warning = '';
  private appliedHint: string | null = null;

  constructor() {
    // A form opened from the XML is drawn without another check of the parent, so the marks are set after the render
    afterEveryRender(() => this.apply());
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (!changes['state']) {
      return;
    }

    this.subscription?.unsubscribe();
    this.warningSubscription?.unsubscribe();
    this.message = '';
    this.warning = '';
    this.subscription = this.state?.message$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(message => {
      this.message = message;
      this.apply();
    }) ?? null;
    // A warning is read by the screen reader like an error, but marks nothing red and is not `aria-invalid`
    this.warningSubscription = this.state?.warning$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(warning => {
      this.warning = warning;
      this.apply();
    }) ?? null;
  }

  onFocusOut(event: FocusEvent): void {
    if (this.appFieldLeaves) {
      this.state?.leave(event);
    }
  }

  onClick(event: MouseEvent): void {
    if ((event.target as Element | null)?.closest('button[aria-label^="Clear"]')) {
      this.state?.typing();
    }
  }

  // The control is drawn by a child component, maybe after the message arrived
  ngDoCheck(): void {
    this.apply();
  }

  private apply(): void {
    const invalid = this.appFieldInvalid ?? !!this.message;
    if (this.host.classList.contains('fl-invalid') !== invalid) {
      if (invalid) {
        this.renderer.addClass(this.host, 'fl-invalid');
      } else {
        this.renderer.removeClass(this.host, 'fl-invalid');
      }
    }

    const control = this.host.querySelector(CONTROL_SELECTOR);
    if (!control) {
      return;
    }

    if (invalid) {
      control.setAttribute('aria-invalid', 'true');
    } else {
      control.removeAttribute('aria-invalid');
    }

    // Whatever error id the control holds is ours: the field of the host has one id. The same goes for the hint
    const others = (control.getAttribute('aria-describedby') ?? '').split(/\s+/)
      .filter(token => token && !token.startsWith('error-') && token !== this.appliedHint && token !== this.appFieldHint);
    this.appliedHint = this.appFieldHint;
    const tokens = [...others, ...(this.appFieldHint ? [this.appFieldHint] : []), ...((invalid || this.warning) && this.state ? [this.state.id] : [])];
    if (tokens.length) {
      control.setAttribute('aria-describedby', tokens.join(' '));
    } else {
      control.removeAttribute('aria-describedby');
    }
  }
}
