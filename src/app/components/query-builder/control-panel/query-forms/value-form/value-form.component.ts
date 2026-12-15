import { FloatFieldComponent } from '../../../../shared/float-field/float-field.component';
import { Component, Input, OnInit, ChangeDetectionStrategy, ChangeDetectorRef, DestroyRef } from '@angular/core';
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
  valueFormControl = new FormControl('');

  @Input() selectedNode: QueryNode;

  constructor(private destroyRef: DestroyRef, private cdr: ChangeDetectorRef) { }

  ngOnInit() {
    bindControlToAttribute(this.valueFormControl, this.selectedNode, AttributeData.Value.InnerText, this.destroyRef, {
      canWrite: value => value !== undefined,
      changeDetector: this.cdr
    });
  }
}
