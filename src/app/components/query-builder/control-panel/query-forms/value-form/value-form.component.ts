import { FloatFieldComponent } from '../../../../shared/float-field/float-field.component';
import { Component, OnInit, ChangeDetectionStrategy, ChangeDetectorRef, DestroyRef, inject, input } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { AttributeData } from '../../../models/constants/attribute-data';
import { QueryNode } from '../../../models/query-node';

import { FormShellComponent } from '../shared/form-shell.component';
import { HlmInputGroupImports } from '@spartan-ng/helm/input-group';
import { bindControlToAttribute } from '../helpers/attribute-binding';
import { FieldErrorComponent } from '../shared/field-error.component';
import { FieldErrorsDirective } from '../shared/field-errors.directive';
import { FormErrors, FormErrorsFactory } from '../shared/form-errors';
import { UnplacedErrorsComponent } from '../shared/unplaced-errors.component';
import { UnparsedEditsService } from '../../../services/unparsed-edits.service';

@Component({
    imports: [
        FieldErrorComponent,
        FieldErrorsDirective,
        UnplacedErrorsComponent,
        FloatFieldComponent,
        HlmInputGroupImports,
        ReactiveFormsModule,
        FormShellComponent
    ],
    selector: 'app-value-form',
    templateUrl: './value-form.component.html',
    changeDetection: ChangeDetectionStrategy.OnPush,
    styles: []
})
export class ValueFormComponent implements OnInit {
  private destroyRef = inject(DestroyRef);
  private cdr = inject(ChangeDetectorRef);
  private formErrors = inject(FormErrorsFactory);
  private unparsedEdits = inject(UnparsedEditsService);

  errors: FormErrors;

  valueFormControl = new FormControl('');

  readonly selectedNode = input.required<QueryNode>();

  ngOnInit() {
    this.errors = this.formErrors.create(this.selectedNode(), { [AttributeData.Value.InnerText.EditorName]: 'afterLeave' }, this.destroyRef);

    this.unparsedEdits.guardControls(this.valueFormControl);

    bindControlToAttribute(this.valueFormControl, this.selectedNode(), AttributeData.Value.InnerText, this.destroyRef, {
      canWrite: value => value !== undefined,
      changeDetector: this.cdr
    });
  }
}
