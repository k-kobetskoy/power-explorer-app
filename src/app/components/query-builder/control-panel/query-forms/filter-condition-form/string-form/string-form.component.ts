import { FloatFieldComponent } from '../../../../../shared/float-field/float-field.component';
import { ChangeDetectionStrategy, ChangeDetectorRef, Component, DestroyRef } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { BehaviorSubject, startWith } from 'rxjs';
import { FilterStaticData } from '../../../../models/constants/ui/filter-static-data';
import { OperatorValueBaseFormComponent } from '../../operator-value-base-form.component';
import { MultiValueNodesService } from '../../../../services/multi-value-nodes.service';
import { ReactiveFormsModule } from '@angular/forms';
import { CommonModule } from '@angular/common';
import { MultiValueFormComponent } from '../multi-value-form/multi-value-form.component';
import { FormsModule } from '@angular/forms';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { NgIcon } from '@ng-icons/core';
import { HlmInputGroupImports } from '@spartan-ng/helm/input-group';
import { OperatorSelectComponent } from '../../shared/operator-select.component';
@Component({
    imports: [
        FloatFieldComponent,
        OperatorSelectComponent,
        NgIcon,
        HlmInputGroupImports,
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

  constructor(multiValueNodesSvc: MultiValueNodesService, destroyRef: DestroyRef, cdr: ChangeDetectorRef) {
    super(multiValueNodesSvc, destroyRef, cdr);
  }

  protected override initializeForm() {
    super.initializeForm();
    this.setupWildcardInfo();
  }

  private setupWildcardInfo() {
    this.operatorFormControl.valueChanges
      .pipe(startWith(this.operatorFormControl.value), takeUntilDestroyed(this.destroyRef))
      .subscribe(value => {
        this.showWildcardInfo$.next(['like', 'not-like'].includes(value?.toLowerCase()));
      });
  }
}
