import { FloatFieldComponent } from '../../../../shared/float-field/float-field.component';
import { Component, OnInit, ChangeDetectionStrategy, ChangeDetectorRef, DestroyRef, inject, input } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { AttributeData } from '../../../models/constants/attribute-data';
import { QueryNode } from '../../../models/query-node';

import { FormShellComponent } from '../shared/form-shell.component';
import { HlmInputGroupImports } from '@spartan-ng/helm/input-group';
import { bindControlToAttribute } from '../helpers/attribute-binding';

@Component({
    imports: [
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

  valueFormControl = new FormControl('');

  // TODO: Skipped for migration because:
  //  Your application code writes to the input. This prevents migration.
  readonly selectedNode = input<QueryNode>(undefined);

  ngOnInit() {
    bindControlToAttribute(this.valueFormControl, this.selectedNode(), AttributeData.Value.InnerText, this.destroyRef, {
      canWrite: value => value !== undefined,
      changeDetector: this.cdr
    });
  }
}
