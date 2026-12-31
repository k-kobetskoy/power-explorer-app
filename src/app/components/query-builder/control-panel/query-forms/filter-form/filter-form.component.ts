import { FloatFieldComponent } from '../../../../shared/float-field/float-field.component';
import { isFetchXmlFalse, isFetchXmlTrue } from 'src/app/components/query-builder/models/fetch-xml-boolean';
import { Component, OnInit, ChangeDetectionStrategy, ChangeDetectorRef, DestroyRef, ElementRef, inject, input } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FilterStaticData } from '../../../models/constants/ui/filter-static-data';
import { AttributeData, IAttributeData } from '../../../models/constants/attribute-data';
import { UNION_HINT } from '../../../models/constants/ui/sql-options';
import { Command } from '../../../core/command';
import { setQuickFind, setQuickFindOverride } from '../../../core/field-commands';
import { attributeValue } from '../../../core/model-node';
import { QueryStore } from '../../../store/query-store';

import { FormShellComponent } from '../shared/form-shell.component';
import {FormsModule} from '@angular/forms';
import { HlmSelectImports } from '@spartan-ng/helm/select';
import { HlmLabel } from '@spartan-ng/helm/label';
import { HlmCheckbox } from '@spartan-ng/helm/checkbox';
import { OptionLabelPipe } from '../helpers/option-label.pipe';
import { NodeBinding } from '../helpers/node-binding';
import { FieldErrorComponent } from '../shared/field-error.component';
import { FieldErrorsDirective } from '../shared/field-errors.directive';
import { FormErrors, FormErrorsFactory } from '../shared/form-errors';
import { UnplacedErrorsComponent } from '../shared/unplaced-errors.component';
import { UnparsedEditsService } from '../../../services/unparsed-edits.service';
import { EntityHintComponent } from '../shared/entity-hint.component';

@Component({
    imports: [
        FieldErrorComponent,
        FieldErrorsDirective,
        EntityHintComponent,
        UnplacedErrorsComponent,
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
  private formErrors = inject(FormErrorsFactory);
  private unparsedEdits = inject(UnparsedEditsService);
  private store = inject(QueryStore);
  private readonly host: HTMLElement = inject(ElementRef).nativeElement;
  private node: NodeBinding;

  errors: FormErrors;

  readonly nodeId = input.required<string>();

  filterTypeFormControl = new FormControl<string | undefined>(AttributeData.Filter.Type.DefaultValue);
  isQuickFindFieldsFormControl = new FormControl(false);
  overrideQuickFindRecordLimitEnabledFormControl = new FormControl(false);
  overrideQuickFindRecordLimitDisabledFormControl = new FormControl(false);
  hintFormControl = new FormControl('', { nonNullable: true });

  readonly filterTypeOptions = FilterStaticData.FilterTypes;
  hintOptions = hintOptionsWith('');
  hintNeedsOr = false;

  ngOnInit() {
    const id = this.nodeId();
    this.node = new NodeBinding(this.store, id, this.destroyRef);
    this.errors = this.formErrors.create(id, {
      [AttributeData.Filter.Type.EditorName]: 'immediately',
      [AttributeData.Filter.IsQuickFind.EditorName]: 'immediately',
      [AttributeData.Filter.OverrideRecordLimit.EditorName]: 'immediately',
      [AttributeData.Filter.BypassQuickFind.EditorName]: 'immediately',
      [AttributeData.Filter.Hint.EditorName]: 'immediately'
    }, this.destroyRef);

    this.unparsedEdits.guardControls(this.filterTypeFormControl);

    this.node.bind(this.filterTypeFormControl, AttributeData.Filter.Type.EditorName, {
      fromModel: value => value?.trim() ? value : AttributeData.Filter.Type.DefaultValue,
      changeDetector: this.cdr
    });

    this.bindCheckbox(this.isQuickFindFieldsFormControl, AttributeData.Filter.IsQuickFind, on => setQuickFind(id, on));
    this.bindCheckbox(this.overrideQuickFindRecordLimitEnabledFormControl, AttributeData.Filter.OverrideRecordLimit,
      on => setQuickFindOverride(id, 'enabled', on));
    this.bindCheckbox(this.overrideQuickFindRecordLimitDisabledFormControl, AttributeData.Filter.BypassQuickFind,
      on => setQuickFindOverride(id, 'disabled', on));

    this.limitQuickFindFlags();
    this.bindHint();
  }

  private bindHint() {
    this.unparsedEdits.guardControls(this.hintFormControl);
    this.node.bind<string>(this.hintFormControl, AttributeData.Filter.Hint.EditorName, {
      fromModel: value => {
        this.hintOptions = hintOptionsWith(value ?? '');
        return value ?? '';
      },
      changeDetector: this.cdr
    });

    // The field is never disabled: a disabled field loses the focus, and Undo can change the type while it has it
    this.store.node$(this.nodeId()).pipe(takeUntilDestroyed(this.destroyRef)).subscribe(node => {
      this.hintNeedsOr = attributeValue(node, AttributeData.Filter.Type.EditorName) !== 'or'
        && !attributeValue(node, AttributeData.Filter.Hint.EditorName);
      this.cdr.markForCheck();
    });
  }

  private bindCheckbox(control: FormControl<boolean | null>, attributeData: IAttributeData, command: (on: boolean) => Command) {
    this.unparsedEdits.guardControls(control);
    this.node.bind<boolean>(control, attributeData.EditorName, {
      fromModel: value => isFetchXmlTrue(value),
      command,
      changeDetector: this.cdr
    });
  }

  /** A disabled button drops the focus to the page, so the focus goes to Is quick find first. */
  private moveFocusOff(inputId: string): void {
    const focused = document.activeElement;
    if (focused?.id === inputId && this.host.contains(focused)) {
      this.host.querySelector<HTMLElement>('#is-quick-find-fields-checkbox')?.focus();
    }
  }

  /**
   * Only the form limits the flags, the XML is never changed by opening it.
   * An override with any value but a missing, empty or false one stays available, so the form can fix it.
   */
  private limitQuickFindFlags() {
    const overrides = [
      {
        control: this.overrideQuickFindRecordLimitEnabledFormControl, name: AttributeData.Filter.OverrideRecordLimit.EditorName,
        inputId: 'override-quick-find-record-limit-enabled-checkbox'
      },
      {
        control: this.overrideQuickFindRecordLimitDisabledFormControl, name: AttributeData.Filter.BypassQuickFind.EditorName,
        inputId: 'override-quick-find-record-limit-disabled-checkbox'
      }
    ];

    this.store.node$(this.nodeId()).pipe(takeUntilDestroyed(this.destroyRef)).subscribe(node => {
      const isQuickFind = isFetchXmlTrue(attributeValue(node, AttributeData.Filter.IsQuickFind.EditorName));
      overrides.forEach(({ control, name, inputId }) => {
        const value = attributeValue(node, name)?.trim();
        const available = isQuickFind || (!!value && !isFetchXmlFalse(value));
        if (available === control.enabled) {
          return;
        }
        if (available) {
          control.enable({ emitEvent: false });
        } else {
          this.moveFocusOff(inputId);
          control.disable({ emitEvent: false });
        }
        this.cdr.markForCheck();
      });
    });
  }
}

/** An unknown value of the query is in the list only while it is the value. */
function hintOptionsWith(value: string): { value: string; name: string }[] {
  const known = [{ value: '', name: '--' }, { value: UNION_HINT, name: 'Union' }];
  return known.some(option => option.value === value) ? known : [...known, { value, name: value }];
}
