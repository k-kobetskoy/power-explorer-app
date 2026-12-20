import { AsyncPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { FieldErrorComponent } from './field-error.component';
import { FormErrors } from './form-errors';

/**
 * The last lines of a form: the errors of the node that have no input in the form, so there would be nowhere to
 * see them. Every error of a node is on its form, under a field or here.
 */
@Component({
  selector: 'app-unplaced-errors',
  imports: [AsyncPipe, FieldErrorComponent],
  template: `
    @for (message of errors().unplaced$ | async; track message; let index = $index) {
      <app-field-error [message]="message" [errorId]="'error-unplaced-' + index" />
    }`,
  styles: [':host { display: flex; flex-direction: column; gap: 6px; } :host:empty { display: none; }'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class UnplacedErrorsComponent {
  readonly errors = input.required<FormErrors>();
}
