import { FloatFieldComponent } from '../../../../shared/float-field/float-field.component';
import { isFetchXmlTrue } from 'src/app/components/query-builder/models/fetch-xml-boolean';
import { Component, OnInit, ChangeDetectionStrategy, ChangeDetectorRef, DestroyRef, inject, input } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { combineLatest, Observable, of } from 'rxjs';
import { distinctUntilChanged, map, switchMap } from 'rxjs/operators';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FilterStaticData } from '../../../models/constants/ui/filter-static-data';
import { QueryNode } from '../../../models/query-node';
import { AttributeData, IAttributeData } from '../../../models/constants/attribute-data';

import { FormShellComponent } from '../shared/form-shell.component';
import {FormsModule} from '@angular/forms';
import { HlmSelectImports } from '@spartan-ng/helm/select';
import { HlmLabel } from '@spartan-ng/helm/label';
import { HlmCheckbox } from '@spartan-ng/helm/checkbox';
import { OptionLabelPipe } from '../helpers/option-label.pipe';
import { bindControlToAttribute } from '../helpers/attribute-binding';

@Component({
    imports: [
        FloatFieldComponent,
        OptionLabelPipe,
        HlmLabel,
        HlmCheckbox,
        HlmSelectImports,
        ReactiveFormsModule,
        FormShellComponent,
        FormsModule
    ],
    selector: 'app-filter-form',
    templateUrl: './filter-form.component.html',
    styleUrls: ['./filter-form.component.css'],
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class FilterFormComponent implements OnInit {
  private destroyRef = inject(DestroyRef);
  private cdr = inject(ChangeDetectorRef);

  readonly selectedNode = input<QueryNode>(undefined);

  filterTypeFormControl = new FormControl<string>(AttributeData.Filter.Type.DefaultValue);
  isQuickFindFieldsFormControl = new FormControl(false);
  overrideQuickFindRecordLimitEnabledFormControl = new FormControl(false);
  overrideQuickFindRecordLimitDisabledFormControl = new FormControl(false);

  readonly filterTypeOptions = FilterStaticData.FilterTypes;

  ngOnInit() {
    bindControlToAttribute(this.filterTypeFormControl, this.selectedNode(), AttributeData.Filter.Type, this.destroyRef, {
      fromModel: value => value?.trim() ? value : AttributeData.Filter.Type.DefaultValue,
      changeDetector: this.cdr
    });

    this.bindCheckbox(this.isQuickFindFieldsFormControl, AttributeData.Filter.IsQuickFind);
    this.bindCheckbox(this.overrideQuickFindRecordLimitEnabledFormControl, AttributeData.Filter.OverrideRecordLimit);
    this.bindCheckbox(this.overrideQuickFindRecordLimitDisabledFormControl, AttributeData.Filter.BypassQuickFind);

    this.limitQuickFindFlags();
  }

  private bindCheckbox(control: FormControl<boolean>, attributeData: IAttributeData) {
    bindControlToAttribute<boolean>(control, this.selectedNode(), attributeData, this.destroyRef, {
      fromModel: value => isFetchXmlTrue(value),
      toModel: value => value.toString(),
      changeDetector: this.cdr
    });
  }

  /**
   * Only the form limits the flags, the XML is never changed by opening it.
   * An override that is already set stays available, so it can be cleared.
   */
  private limitQuickFindFlags() {
    const overrides = [this.overrideQuickFindRecordLimitEnabledFormControl, this.overrideQuickFindRecordLimitDisabledFormControl];

    combineLatest([
      this.isTrue$(AttributeData.Filter.IsQuickFind),
      this.isTrue$(AttributeData.Filter.OverrideRecordLimit),
      this.isTrue$(AttributeData.Filter.BypassQuickFind)
    ]).pipe(takeUntilDestroyed(this.destroyRef)).subscribe(([isQuickFind, ...overrideValues]) => {
      overrides.forEach((control, index) => {
        const available = isQuickFind || overrideValues[index];
        if (available === control.enabled) {
          return;
        }
        if (available) {
          control.enable({ emitEvent: false });
        } else {
          control.disable({ emitEvent: false });
        }
        this.cdr.markForCheck();
      });
    });

    // Unlike the writes of the form to the node, these clear a flag that is set, so they emit
    const clearOthers = (checked: boolean, others: FormControl<boolean>[]) => {
      if (checked) {
        others.filter(other => other.value).forEach(other => other.setValue(false));
      }
    };

    this.overrideQuickFindRecordLimitEnabledFormControl.valueChanges.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(checked => clearOthers(checked, [this.overrideQuickFindRecordLimitDisabledFormControl]));
    this.overrideQuickFindRecordLimitDisabledFormControl.valueChanges.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(checked => clearOthers(checked, [this.overrideQuickFindRecordLimitEnabledFormControl]));
    this.isQuickFindFieldsFormControl.valueChanges.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(checked => clearOthers(!checked, overrides));
  }

  private isTrue$(attributeData: IAttributeData): Observable<boolean> {
    return this.selectedNode().attributes$.pipe(
      map(attributes => attributes.find(attribute => attribute.editorName === attributeData.EditorName)),
      distinctUntilChanged(),
      switchMap(attribute => attribute ? attribute.value$ : of<string>(null)),
      map(value => isFetchXmlTrue(value)),
      distinctUntilChanged()
    );
  }
}
