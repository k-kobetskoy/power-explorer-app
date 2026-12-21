import { FloatFieldComponent } from '../../../../../shared/float-field/float-field.component';
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { FilterStaticData } from '../../../../models/constants/ui/filter-static-data';
import { FilterOperatorTypes } from '../../../../models/constants/ui/option-set-types';
import { valueInputFor, valueKindFor } from '../../../../models/constants/value-format';
import { OperatorValueBaseFormComponent } from '../../operator-value-base-form.component';
import { MultiValueFormComponent } from '../multi-value-form/multi-value-form.component';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { NgIcon } from '@ng-icons/core';
import { HlmInputGroupImports } from '@spartan-ng/helm/input-group';
import { DateTimeLocalValueAccessor } from './date-time-local-value';
import { OperatorSelectComponent } from '../../shared/operator-select.component';
import { clearAndFocus } from '../../helpers/clear-field';
import { FieldErrorComponent } from '../../shared/field-error.component';
import { FieldErrorsDirective } from '../../shared/field-errors.directive';
import { CompareModeToggleComponent } from '../../shared/compare-mode-toggle.component';
import { ValueOfFieldComponent } from '../../shared/valueof-field.component';

export type ScalarFilterType = typeof FilterOperatorTypes.NUMBER | typeof FilterOperatorTypes.ID | typeof FilterOperatorTypes.DATE_TIME;

const SCALAR_FILTERS = {
  [FilterOperatorTypes.NUMBER]: {
    inputType: 'text', placeholder: 'Enter numeric value'
  },
  [FilterOperatorTypes.ID]: {
    inputType: 'text', placeholder: 'Enter GUID or ID value'
  },
  [FilterOperatorTypes.DATE_TIME]: {
    inputType: 'datetime-local', placeholder: 'Choose a date and time'
  },
};

/** Operator and a value typed into one input: number, id and date-time attributes. */
@Component({
    imports: [
        FloatFieldComponent,
        OperatorSelectComponent,
        FieldErrorComponent,
        FieldErrorsDirective,
        CompareModeToggleComponent,
        ValueOfFieldComponent,
        NgIcon,
        HlmInputGroupImports,
        HlmButtonImports,
        CommonModule,
        ReactiveFormsModule,
        MultiValueFormComponent,
        DateTimeLocalValueAccessor
    ],
    selector: 'app-scalar-value-form',
    templateUrl: './scalar-value-form.component.html',
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class ScalarValueFormComponent extends OperatorValueBaseFormComponent {
  readonly clearAndFocus = clearAndFocus;
  readonly filterType = input.required<ScalarFilterType>();

  get settings() {
    return SCALAR_FILTERS[this.filterType()];
  }

  // The kind of the value says the input: a count, a year or a period is a number whatever the column type, `on` takes a day
  // and so does a date of a column that holds only a day. A time already in the query stays until another day is picked.
  private get input() {
    const kind = valueKindFor(this.operatorFormControl.value ?? '', this.attributeType());
    return valueInputFor(kind === 'date' && this.dateOnly ? 'day' : kind);
  }

  get inputType(): string {
    return this.input?.type ?? (FilterStaticData.isIntegerOperator(this.operatorFormControl.value ?? '') ? 'text' : this.settings.inputType);
  }

  get placeholder(): string {
    return this.input?.placeholder
      ?? (FilterStaticData.isIntegerOperator(this.operatorFormControl.value ?? '') ? 'Enter a whole number' : this.settings.placeholder);
  }

  /** The label of a date input stays above it, as the browser shows its own format inside. */
  get isDateInput(): boolean {
    return this.inputType === 'datetime-local' || this.inputType === 'date';
  }
}
