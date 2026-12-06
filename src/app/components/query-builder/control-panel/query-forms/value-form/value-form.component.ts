import { Component, Input, OnChanges, OnDestroy, SimpleChanges } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { Subject } from 'rxjs';
import { distinctUntilChanged, takeUntil } from 'rxjs/operators';
import { AttributeData } from '../../../models/constants/attribute-data';
import { QueryNode } from '../../../models/query-node';
import { BaseFormComponent } from '../base-form.component';
import { MatFormFieldModule } from '@angular/material/form-field';
import { CommonModule } from '@angular/common';
import { MatInputModule } from '@angular/material/input';
import { NodeActionsComponent } from '../node-actions/node-actions.component';

@Component({
    imports: [
        CommonModule,
        ReactiveFormsModule,
        MatFormFieldModule,
        MatInputModule,
        NodeActionsComponent
    ],
    selector: 'app-value-form',
    templateUrl: './value-form.component.html',
    styles: []
})
export class ValueFormComponent extends BaseFormComponent implements OnDestroy, OnChanges {
  protected destroy$ = new Subject<void>();

  valueFormControl = new FormControl('');

  @Input() attributeValue: string;
  @Input() selectedNode: QueryNode;

  ngOnChanges(changes: SimpleChanges) {
    if ((changes['selectedNode'] || changes['attributeValue']) && this.selectedNode) {
      this.destroy$.next();
      this.initializeForm();
    }
  }

  protected initializeForm() {
    if (!this.selectedNode) return;

    this.applyCurrentValues();

    this.setupModelToFormBindings();
    this.setupFormToModelBindings();
  }

  private applyCurrentValues() {
    const value = this.getAttribute(AttributeData.Value.InnerText, this.selectedNode);

    this.valueFormControl.reset(value?.value$.value ?? '', { emitEvent: false });
  }

  protected setupModelToFormBindings() {
    this.selectedNode.attributes$
      .pipe(
        distinctUntilChanged(),
        takeUntil(this.destroy$)
      )
      .subscribe(attributes => {
        const value = attributes.find(attr => attr.editorName === AttributeData.Value.InnerText.EditorName);

        if (!value) {
          if (this.valueFormControl.value) {
            this.valueFormControl.setValue(null, { emitEvent: false });
          }
        } else if (value.value$.value !== this.valueFormControl.value) {
          this.valueFormControl.setValue(value.value$.value, { emitEvent: false });
        }
      });
  }

  protected setupFormToModelBindings() {
    this.valueFormControl.valueChanges
      .pipe(
        distinctUntilChanged(),
        takeUntil(this.destroy$)
      )
      .subscribe(value => {
        if (value !== undefined) {
          this.updateAttribute(AttributeData.Value.InnerText, this.selectedNode, value);
        }
      });
  }

  ngOnDestroy() {
    this.destroy$.next();
    this.destroy$.complete();
  }
} 