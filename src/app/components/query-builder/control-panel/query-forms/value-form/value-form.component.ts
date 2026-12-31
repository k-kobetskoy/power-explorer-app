import { FloatFieldComponent } from '../../../../shared/float-field/float-field.component';
import { Component, OnInit, ChangeDetectionStrategy, ChangeDetectorRef, DestroyRef, inject, input } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { AttributeData } from '../../../models/constants/attribute-data';

import { FormShellComponent } from '../shared/form-shell.component';
import { HlmInputGroupImports } from '@spartan-ng/helm/input-group';
import { NodeBinding } from '../helpers/node-binding';
import { FieldErrorComponent } from '../shared/field-error.component';
import { FieldErrorsDirective } from '../shared/field-errors.directive';
import { FormErrors, FormErrorsFactory } from '../shared/form-errors';
import { UnplacedErrorsComponent } from '../shared/unplaced-errors.component';
import { UnparsedEditsService } from '../../../services/unparsed-edits.service';
import { QueryStore } from '../../../store/query-store';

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
  private store = inject(QueryStore);

  errors: FormErrors;

  valueFormControl = new FormControl('');

  readonly nodeId = input.required<string>();

  ngOnInit() {
    const node = new NodeBinding(this.store, this.nodeId(), this.destroyRef);
    this.errors = this.formErrors.create(this.nodeId(), { [AttributeData.Value.InnerText.EditorName]: 'afterLeave' }, this.destroyRef);

    this.unparsedEdits.guardControls(this.valueFormControl);

    node.bind(this.valueFormControl, AttributeData.Value.InnerText.EditorName, { changeDetector: this.cdr });
  }
}
