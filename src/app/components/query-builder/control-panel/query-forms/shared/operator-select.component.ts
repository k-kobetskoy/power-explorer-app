import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { HlmSelectImports } from '@spartan-ng/helm/select';
import { FloatFieldComponent } from '../../../../shared/float-field/float-field.component';
import { OptionLabelPipe } from '../helpers/option-label.pipe';
import { FieldErrorComponent } from './field-error.component';
import { FieldErrorsDirective } from './field-errors.directive';
import { FieldErrorState } from './form-errors';

/** The Operator field of a condition: a select over the operators of one attribute type. */
@Component({
    imports: [FloatFieldComponent, FieldErrorComponent, FieldErrorsDirective, OptionLabelPipe, HlmSelectImports, ReactiveFormsModule],
    selector: 'app-operator-select',
    template: `
<div class="flex flex-col gap-1.5 ">
  <app-float-field label="Operator" [for]="inputId()" [appFieldErrors]="field()">
    <div class="relative">
      <hlm-select [formControl]="control()" [itemToString]="options() | optionLabel">
        <hlm-select-trigger [buttonId]="inputId()" class="w-full">
          <hlm-select-value placeholder="" />
        </hlm-select-trigger>
        <hlm-select-content *hlmSelectPortal>
          @for (option of options(); track option) {
            <hlm-select-item [value]="option.value">{{option.name}}</hlm-select-item>
          }
        </hlm-select-content>
      </hlm-select>
    </div>
  </app-float-field>
  <app-field-error [field]="field()" />
</div>`,
    styles: [':host { display: contents; }'],
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class OperatorSelectComponent {
  readonly control = input.required<FormControl>();
  readonly options = input.required<{
    value: string;
    name: string;
}[]>();
  /** Id of the select button, the target of the label. */
  readonly inputId = input.required<string>();
  /** The error state of the field, when the form shows errors. */
  readonly field = input<FieldErrorState>();
}
