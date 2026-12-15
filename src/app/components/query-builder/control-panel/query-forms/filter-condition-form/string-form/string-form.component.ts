import { FloatFieldComponent } from '../../../../../shared/float-field/float-field.component';
import { ChangeDetectionStrategy, Component } from '@angular/core';
import { BehaviorSubject, startWith, takeUntil } from 'rxjs';
import { FilterStaticData } from '../../../../models/constants/ui/filter-static-data';
import { OperatorValueBaseFormComponent } from '../../operator-value-base-form.component';
import { MultiValueNodesService } from '../../../../services/multi-value-nodes.service';
import { ReactiveFormsModule } from '@angular/forms';
import { CommonModule } from '@angular/common';
import { MultiValueFormComponent } from '../multi-value-form/multi-value-form.component';
import { FormsModule } from '@angular/forms';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { NgIcon } from '@ng-icons/core';
import { HlmSelectImports } from '@spartan-ng/helm/select';
import { HlmInputGroupImports } from '@spartan-ng/helm/input-group';
import { OptionLabelPipe } from '../../helpers/option-label.pipe';
@Component({
    imports: [
        FloatFieldComponent,
        OptionLabelPipe,
        NgIcon,
        HlmInputGroupImports,
        HlmSelectImports,
        HlmButtonImports,
        CommonModule,
        ReactiveFormsModule,
        MultiValueFormComponent,
        FormsModule
    ],
    selector: 'app-string-form',
    templateUrl: './string-form.component.html',
    styleUrls: ['./string-form.component.css'],
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class StringFormComponent extends OperatorValueBaseFormComponent {
  showWildcardInfo$ = new BehaviorSubject<boolean>(false);
  readonly filterOperators = FilterStaticData.FilterStringOperators;

  constructor(multiValueNodesSvc: MultiValueNodesService) {
    super(multiValueNodesSvc);
  }

  protected override initializeForm() {
    super.initializeForm();
    this.setupWildcardInfo();
  }

  private setupWildcardInfo() {
    this.operatorFormControl.valueChanges
      .pipe(startWith(this.operatorFormControl.value), takeUntil(this.destroy$))
      .subscribe(value => {
        this.showWildcardInfo$.next(['like', 'not-like'].includes(value?.toLowerCase()));
      });
  }
}
