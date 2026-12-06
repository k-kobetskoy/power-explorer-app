import { ChangeDetectionStrategy, Component } from '@angular/core';
import { BehaviorSubject, Observable } from 'rxjs';
import { takeUntil } from 'rxjs/operators';
import { FilterStaticData } from '../../../../models/constants/ui/filter-static-data';
import { PicklistEntityService } from '../../../../services/entity-services/picklist-entity.service';
import { PicklistModel } from 'src/app/models/incoming/picklist/picklist-model';
import { AttributeType } from '../../../../models/constants/dataverse/attribute-types';
import { OperatorValueBaseFormComponent } from '../../operator-value-base-form.component';
import { MultiValueNodesService } from 'src/app/components/query-builder/services/multi-value-nodes.service';
import { MatInputModule } from '@angular/material/input';
import { ReactiveFormsModule } from '@angular/forms';
import { CommonModule } from '@angular/common';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { MatOptionModule } from '@angular/material/core';
import { QuickActionsComponent } from '../../quick-actions/quick-actions.component';
import { MultiValueFormComponent } from '../multi-value-form/multi-value-form.component';
import { parentEntityMetadata$ } from '../../helpers/entity-metadata'; 
import { MatButtonModule } from '@angular/material/button';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSelectModule } from '@angular/material/select';
@Component({
    imports: [
        CommonModule,
        ReactiveFormsModule,
        MatFormFieldModule,
        MatInputModule,
        MatAutocompleteModule,
        MatOptionModule,
        MultiValueFormComponent,
        MatButtonModule,
        FormsModule,
        MatIconModule,
        MatProgressSpinnerModule,
        MatSelectModule,
        MatInputModule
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
  readonly filterOperators = FilterStaticData.FilterPickListOperators;
  picklistOptions$: Observable<PicklistModel[]>;
  isLoading$ : BehaviorSubject<boolean>;
  constructor(
    private picklistService: PicklistEntityService, 
    multiValueNodesSvc: MultiValueNodesService) 
    { super(multiValueNodesSvc); }

  protected override initializeForm() {
    super.initializeForm();
    this.isLoading$ = this.picklistService.getPicklistOptionsIsLoading$;
    this.setupPicklistOptions();
  }

  private setupPicklistOptions() {
    this.picklistOptions$ = parentEntityMetadata$<PicklistModel[]>(this.selectedNode.getParentEntity(), {
      load: entityName => this.picklistService.getOptions(entityName, this.attributeValue, AttributeType.PICKLIST, true),
      empty: [],
      loading$: this.isLoading$
    }).pipe(takeUntil(this.destroy$));
  }
}
