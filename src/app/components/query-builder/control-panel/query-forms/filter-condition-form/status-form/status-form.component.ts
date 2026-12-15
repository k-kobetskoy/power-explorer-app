import { FloatFieldComponent } from '../../../../../shared/float-field/float-field.component';
import { ChangeDetectionStrategy, Component } from '@angular/core';
import { OperatorValueBaseFormComponent } from '../../operator-value-base-form.component';
import { StatusEntityService } from 'src/app/components/query-builder/services/entity-services/status-entity.service';
import { MultiValueNodesService } from 'src/app/components/query-builder/services/multi-value-nodes.service';
import { FilterStaticData } from 'src/app/components/query-builder/models/constants/ui/filter-static-data';
import { StateModel } from 'src/app/models/incoming/status/state-response-model';
import { Observable, takeUntil } from 'rxjs';
import { FormsModule, ReactiveFormsModule } from '@angular/forms';
import { CommonModule } from '@angular/common';
import { QuickActionsComponent } from '../../quick-actions/quick-actions.component';
import { MultiValueFormComponent } from '../multi-value-form/multi-value-form.component';
import { parentEntityMetadata$ } from '../../helpers/entity-metadata';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { NgIcon } from '@ng-icons/core';
import { HlmSelectImports } from '@spartan-ng/helm/select';
import { OptionLabelPipe, sameOptionValue } from '../../helpers/option-label.pipe';

@Component({
    imports: [
        FloatFieldComponent,
        OptionLabelPipe,
        NgIcon,
        HlmButtonImports,
        HlmSelectImports,
        CommonModule,
        ReactiveFormsModule,
        MultiValueFormComponent,
        FormsModule
    ],
    selector: 'app-status-form',
    templateUrl: './status-form.component.html',
    styleUrls: ['./status-form.component.css'],
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class StatusFormComponent extends OperatorValueBaseFormComponent {
  readonly sameOptionValue = sameOptionValue;


  readonly filterOperators = FilterStaticData.FilterPickListOperators;
  statusOptions$: Observable<StateModel[]>;

  constructor(
    private statusService: StatusEntityService, 
    multiValueNodesSvc: MultiValueNodesService) {
    super(multiValueNodesSvc);
  }
  protected override initializeForm() {
    super.initializeForm();
    this.setupStatusOptions();
  }

  private setupStatusOptions() {
    this.statusOptions$ = parentEntityMetadata$<StateModel[]>(this.selectedNode.getParentEntity(), {
      load: entityName => this.statusService.getStateOrStatusCodeValues(entityName, this.attributeValue, true),
      empty: [],
      loading$: this.statusService.getStateOrStatusCodeValuesIsLoading$
    }).pipe(takeUntil(this.destroy$));
  }
}
