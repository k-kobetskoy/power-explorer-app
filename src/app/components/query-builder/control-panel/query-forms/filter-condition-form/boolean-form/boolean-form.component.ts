import { FloatFieldComponent } from '../../../../../shared/float-field/float-field.component';
import { ChangeDetectionStrategy, Component } from '@angular/core';
import { BehaviorSubject, Observable } from 'rxjs';
import { takeUntil } from 'rxjs/operators';
import { BooleanModel } from 'src/app/models/incoming/boolean/boolean-model';
import { BooleanEntityService } from '../../../../services/entity-services/boolean-entity.service';
import { FilterStaticData } from '../../../../models/constants/ui/filter-static-data';
import { OperatorValueBaseFormComponent } from '../../operator-value-base-form.component';
import { MultiValueNodesService } from 'src/app/components/query-builder/services/multi-value-nodes.service';
import { FormsModule, ReactiveFormsModule } from '@angular/forms';
import { CommonModule } from '@angular/common';
import { MultiValueFormComponent } from '../multi-value-form/multi-value-form.component';
import { parentEntityMetadata$ } from '../../helpers/entity-metadata';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { NgIcon } from '@ng-icons/core';
import { HlmSelectImports } from '@spartan-ng/helm/select';
import { HlmSpinner } from '@spartan-ng/helm/spinner';
import { OptionLabelPipe, sameOptionValue } from '../../helpers/option-label.pipe';
@Component({
    imports: [
        FloatFieldComponent,
        OptionLabelPipe,
        NgIcon,
        HlmButtonImports,
        HlmSpinner,
        HlmSelectImports,
        CommonModule,
        ReactiveFormsModule,
        MultiValueFormComponent,
        FormsModule
    ],
    selector: 'app-boolean-form',
    templateUrl: './boolean-form.component.html',
    styleUrls: ['./boolean-form.component.css'],
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class BooleanFormComponent extends OperatorValueBaseFormComponent {
  readonly sameOptionValue = sameOptionValue;

  booleanOptions$: Observable<BooleanModel>;
  readonly isLoading$ = new BehaviorSubject<boolean>(false);

  readonly filterOperators = FilterStaticData.FilterBooleanOperators;

  constructor(
    private booleanService: BooleanEntityService, multiValueNodesSvc: MultiValueNodesService) { 
      super(multiValueNodesSvc); 
    }

  protected override initializeForm() {
    super.initializeForm();
    this.setupBooleanOptions();
  }

  private setupBooleanOptions() {
    this.booleanOptions$ = parentEntityMetadata$<BooleanModel>(this.selectedNode.getParentEntity(), {
      load: (entityName, loading) => this.booleanService.getBooleanValues(entityName, this.attributeValue, loading),
      empty: null,
      loading$: this.isLoading$,
      retryOn$: this.booleanService.changes$
    }).pipe(takeUntil(this.destroy$));
  }
}
