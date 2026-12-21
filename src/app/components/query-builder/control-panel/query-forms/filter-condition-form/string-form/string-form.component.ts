import { FloatFieldComponent } from '../../../../../shared/float-field/float-field.component';
import { ChangeDetectionStrategy, Component } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { BehaviorSubject, startWith } from 'rxjs';
import { OperatorValueBaseFormComponent } from '../../operator-value-base-form.component';
import { ReactiveFormsModule } from '@angular/forms';
import { CommonModule } from '@angular/common';
import { MultiValueFormComponent } from '../multi-value-form/multi-value-form.component';
import { FormsModule } from '@angular/forms';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { NgIcon } from '@ng-icons/core';
import { HlmInputGroupImports } from '@spartan-ng/helm/input-group';
import { OperatorSelectComponent } from '../../shared/operator-select.component';
import { clearAndFocus } from '../../helpers/clear-field';
import { FieldErrorComponent } from '../../shared/field-error.component';
import { FieldErrorsDirective } from '../../shared/field-errors.directive';
import { CompareModeToggleComponent } from '../../shared/compare-mode-toggle.component';
import { ValueOfFieldComponent } from '../../shared/valueof-field.component';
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
        FormsModule
    ],
    selector: 'app-string-form',
    templateUrl: './string-form.component.html',
    styleUrls: ['./string-form.component.css'],
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class StringFormComponent extends OperatorValueBaseFormComponent {
  readonly clearAndFocus = clearAndFocus;
  showWildcardInfo$ = new BehaviorSubject<boolean>(false);

  protected override initializeForm() {
    super.initializeForm();
    this.setupWildcardInfo();
  }

  private setupWildcardInfo() {
    this.operatorFormControl.valueChanges
      .pipe(startWith(this.operatorFormControl.value), takeUntilDestroyed(this.destroyRef))
      .subscribe(value => {
        this.showWildcardInfo$.next(['like', 'not-like'].includes(value?.toLowerCase() ?? ''));
      });
  }
}
