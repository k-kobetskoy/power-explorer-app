import { FloatFieldComponent } from '../../../../../shared/float-field/float-field.component';
import { ChangeDetectionStrategy, Component } from '@angular/core';
import { BehaviorSubject, Observable } from 'rxjs';
import { takeUntil } from 'rxjs/operators';
import { FilterStaticData } from '../../../../models/constants/ui/filter-static-data';
import { PicklistEntityService } from '../../../../services/entity-services/picklist-entity.service';
import { PicklistModel } from 'src/app/models/incoming/picklist/picklist-model';
import { AttributeType } from '../../../../models/constants/dataverse/attribute-types';
import { OperatorValueBaseFormComponent } from '../../operator-value-base-form.component';
import { MultiValueNodesService } from 'src/app/components/query-builder/services/multi-value-nodes.service';
import { ReactiveFormsModule } from '@angular/forms';
import { CommonModule } from '@angular/common';
import { QuickActionsComponent } from '../../quick-actions/quick-actions.component';
import { MultiValueFormComponent } from '../multi-value-form/multi-value-form.component';
import { parentEntityMetadata$ } from '../../helpers/entity-metadata'; 
import { FormsModule } from '@angular/forms';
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
    selector: 'app-picklist-form',
    templateUrl: './picklist-form.component.html',
    styles: [`
    .form-container {
      display: flex;
      flex-direction: column;
      gap: 1rem;
    }

    .form-field {
      width: 100%;
    }

    .option-content {
      display: flex;
      flex-direction: column;
      padding: 4px 0;
    }

    .option-label {
      font-weight: 500;
    }

    .option-value {
      font-size: 0.85em;
      color: var(--muted-foreground);
    }

    .error-message {
      color: var(--destructive);
      font-size: 12px;
      margin-top: 4px;
    }
  `],
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class PicklistFormComponent extends OperatorValueBaseFormComponent {
  readonly sameOptionValue = sameOptionValue;

  readonly filterOperators = FilterStaticData.FilterPickListOperators;
  picklistOptions$: Observable<PicklistModel[]>;
  readonly isLoading$ = new BehaviorSubject<boolean>(false);
  constructor(
    private picklistService: PicklistEntityService, 
    multiValueNodesSvc: MultiValueNodesService) 
    { super(multiValueNodesSvc); }

  protected override initializeForm() {
    super.initializeForm();
    this.setupPicklistOptions();
  }

  private setupPicklistOptions() {
    this.picklistOptions$ = parentEntityMetadata$<PicklistModel[]>(this.selectedNode.getParentEntity(), {
      load: (entityName, loading) => this.picklistService.getOptions(entityName, this.attributeValue, AttributeType.PICKLIST, loading),
      empty: [],
      loading$: this.isLoading$,
      retryOn$: this.picklistService.changes$
    }).pipe(takeUntil(this.destroy$));
  }
}
