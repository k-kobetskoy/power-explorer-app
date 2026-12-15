import { FloatFieldComponent } from '../../../../../shared/float-field/float-field.component';
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, ChangeDetectorRef, Component, DestroyRef, Input } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { FilterStaticData } from '../../../../models/constants/ui/filter-static-data';
import { FilterOperatorTypes } from '../../../../models/constants/ui/option-set-types';
import { MultiValueNodesService } from '../../../../services/multi-value-nodes.service';
import { OperatorValueBaseFormComponent } from '../../operator-value-base-form.component';
import { MultiValueFormComponent } from '../multi-value-form/multi-value-form.component';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { NgIcon } from '@ng-icons/core';
import { HlmInputGroupImports } from '@spartan-ng/helm/input-group';
import { OperatorSelectComponent } from '../../shared/operator-select.component';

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
        NgIcon,
        HlmInputGroupImports,
                HlmButtonImports,
        CommonModule,
        ReactiveFormsModule,
        MultiValueFormComponent
    ],
    selector: 'app-scalar-value-form',
    templateUrl: './scalar-value-form.component.html',
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class ScalarValueFormComponent extends OperatorValueBaseFormComponent {
  @Input() filterType: ScalarFilterType;

  constructor(multiValueNodesService: MultiValueNodesService, destroyRef: DestroyRef, cdr: ChangeDetectorRef) {
    super(multiValueNodesService, destroyRef, cdr);
  }

  get settings() {
    return SCALAR_FILTERS[this.filterType];
  }
}
