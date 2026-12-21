import { AsyncPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { STATUS_ICONS } from '../../../../shared/status-icons';
import { FieldErrorState } from './form-errors';

/**
 * The error of a form field, right under the field. Give it the state of the field, or a message and an id for an
 * error that no field owns. The host is always in the DOM, so the screen reader hears an error that appears.
 * A field with a warning and no error shows the warning in the same place: the icon of the tree, the text in the
 * normal colour. The field itself stays unmarked (no red outline, no `aria-invalid`), see FieldErrorsDirective.
 */
@Component({
  selector: 'app-field-error',
  imports: [AsyncPipe, NgIcon],
  providers: [provideIcons({ ...STATUS_ICONS })],
  host: { 'aria-live': 'polite' },
  template: `
    @let error = field() ? (field().message$ | async) : message();
    @let warning = field() && !error ? (field().warning$ | async) : '';
    @if (error) {
      <p [id]="field()?.id ?? errorId()" class="flex items-start gap-1 text-xs text-destructive">
        <ng-icon name="peIconError" class="icon-error mt-px shrink-0 text-sm" aria-hidden="true" />
        <span class="min-w-0 [overflow-wrap:anywhere]">{{ error }}</span>
      </p>
    } @else if (warning) {
      <p [id]="field().id" class="flex items-start gap-1 text-xs text-foreground">
        <ng-icon name="peIconWarning" class="icon-warning mt-px shrink-0 text-sm" aria-hidden="true" />
        <span class="min-w-0 [overflow-wrap:anywhere]">{{ warning }}</span>
      </p>
    }`,
  styles: [':host { display: contents; }'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class FieldErrorComponent {
  readonly field = input<FieldErrorState>();
  readonly message = input<string>('');
  readonly errorId = input<string>('');
}
