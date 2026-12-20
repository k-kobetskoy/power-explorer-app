import { FloatFieldComponent } from '../../../../../shared/float-field/float-field.component';
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { FilterStaticData } from '../../../../models/constants/ui/filter-static-data';
import { FilterOperatorTypes } from '../../../../models/constants/ui/option-set-types';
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

export type ScalarFilterType = typeof FilterOperatorTypes.NUMBER | typeof FilterOperatorTypes.ID | typeof FilterOperatorTypes.DATE_TIME;

const SCALAR_FILTERS = {
  [FilterOperatorTypes.NUMBER]: {
    operators: FilterStaticData.FilterNumberOperators, inputType: 'text', placeholder: 'Enter numeric value'
  },
  [FilterOperatorTypes.ID]: {
    operators: FilterStaticData.FilterIdOperators, inputType: 'text', placeholder: 'Enter GUID or ID value'
  },
  [FilterOperatorTypes.DATE_TIME]: {
    operators: FilterStaticData.FilterDateTimeOperators, inputType: 'datetime-local', placeholder: 'Choose a date and time'
  },
};

/** Operator and a value typed into one input: number, id and date-time attributes. */
@Component({
    imports: [
        FloatFieldComponent,
        OperatorSelectComponent,
        FieldErrorComponent,
        FieldErrorsDirective,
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
  readonly filterType = input<ScalarFilterType>(undefined);

  get settings() {
    return SCALAR_FILTERS[this.filterType()];
  }

  // Operators with a count, a year or a period take a number, whatever the column type
  get inputType(): string {
    return FilterStaticData.isIntegerOperator(this.operatorFormControl.value) ? 'text' : this.settings.inputType;
  }

  get placeholder(): string {
    return FilterStaticData.isIntegerOperator(this.operatorFormControl.value) ? 'Enter a whole number' : this.settings.placeholder;
  }
}
