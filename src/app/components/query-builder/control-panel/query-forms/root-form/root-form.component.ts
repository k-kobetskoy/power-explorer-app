import { FloatFieldComponent } from '../../../../shared/float-field/float-field.component';
import { isFetchXmlTrue } from 'src/app/components/query-builder/models/fetch-xml-boolean';
import { Component, ChangeDetectionStrategy, ChangeDetectorRef, DestroyRef, OnInit, inject, input } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { AttributeData, IAttributeData } from '../../../models/constants/attribute-data';

import { FormShellComponent } from '../shared/form-shell.component';
import { HlmSelectImports } from '@spartan-ng/helm/select';
import { HlmInputGroupImports } from '@spartan-ng/helm/input-group';
import { HlmLabel } from '@spartan-ng/helm/label';
import { HlmCheckbox } from '@spartan-ng/helm/checkbox';
import { HlmAccordionImports } from '@spartan-ng/helm/accordion';
import { OptionLabelPipe } from '../helpers/option-label.pipe';
import { NodeBinding } from '../helpers/node-binding';
import { FieldErrorComponent } from '../shared/field-error.component';
import { UnplacedErrorsComponent } from '../shared/unplaced-errors.component';
import { FieldErrorsDirective } from '../shared/field-errors.directive';
import { FormErrors, FormErrorsFactory } from '../shared/form-errors';
import { AggregateMismatchCardComponent } from '../shared/aggregate-mismatch-card.component';
import { UnparsedEditsService } from '../../../services/unparsed-edits.service';
import { QueryStore } from '../../../store/query-store';
import { SqlOptionsFieldComponent } from './sql-options-field.component';

@Component({
    imports: [
        FieldErrorComponent,
        AggregateMismatchCardComponent,
        UnplacedErrorsComponent,
        FieldErrorsDirective,
        FloatFieldComponent,
        OptionLabelPipe,
        HlmLabel,
        HlmAccordionImports,
        HlmCheckbox,
        HlmInputGroupImports,
        HlmSelectImports,
        ReactiveFormsModule,
        FormShellComponent,
        SqlOptionsFieldComponent
    ],
    selector: 'app-root-form',
    templateUrl: './root-form.component.html',
    styleUrls: ['./root-form.component.css'],
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class RootFormComponent implements OnInit {
  private destroyRef = inject(DestroyRef);
  private cdr = inject(ChangeDetectorRef);
  private formErrors = inject(FormErrorsFactory);
  private unparsedEdits = inject(UnparsedEditsService);

  readonly dataSourceOptions = [{ value: '', label: '--' }, { value: 'retained', label: 'Retained (long-term retention)' }, { value: 'bin', label: 'Deleted (recycle bin)' }];

    readonly nodeId = input.required<string>();

    private store = inject(QueryStore);
    private node: NodeBinding;

    topFormControl = new FormControl('');
    distinctFormControl = new FormControl(false);
    aggregateFormControl = new FormControl(false);
    totalRecordsCountFormControl = new FormControl(false);
    lateMaterializeFormControl = new FormControl(false);
    useRawOrderByFormControl = new FormControl(false);
    recordsPerPageFormControl = new FormControl('');
    pageFormControl = new FormControl('');
    pagingCookieFormControl = new FormControl('');
    dataSourceFormControl = new FormControl('');

    /** Opens the Advanced Options when a node arrives with a value there. */
    advancedOpened = false;

    errors: FormErrors;

    ngOnInit() {
        this.node = new NodeBinding(this.store, this.nodeId(), this.destroyRef);
        this.errors = this.formErrors.create(this.nodeId(), {
            [AttributeData.Root.Top.EditorName]: 'immediately',
            [AttributeData.Root.RecordsPerPage.EditorName]: 'immediately',
            [AttributeData.Root.Page.EditorName]: 'immediately'
        }, this.destroyRef);
        this.bindText(this.topFormControl, AttributeData.Root.Top);
        this.bindText(this.recordsPerPageFormControl, AttributeData.Root.RecordsPerPage);
        this.bindText(this.pageFormControl, AttributeData.Root.Page);
        this.bindText(this.pagingCookieFormControl, AttributeData.Root.PagingCookie);
        this.bindText(this.dataSourceFormControl, AttributeData.Root.DataSource);

        this.bindCheckbox(this.distinctFormControl, AttributeData.Root.Distinct);
        this.bindCheckbox(this.aggregateFormControl, AttributeData.Root.Aggregate);
        this.bindCheckbox(this.totalRecordsCountFormControl, AttributeData.Root.TotalRecordsCount);
        this.bindCheckbox(this.lateMaterializeFormControl, AttributeData.Root.LateMaterialize);
        this.bindCheckbox(this.useRawOrderByFormControl, AttributeData.Root.UseRawOrderBy);

        this.advancedOpened = !!this.pagingCookieFormControl.value || !!this.dataSourceFormControl.value || !!this.useRawOrderByFormControl.value
            || !!this.node.value(AttributeData.Root.Options.EditorName);
    }

    // A number input holds a number while the node holds its text: the same number is not a change. While the number
    // is not complete ('-', '1e') the input holds null, and the empty text of the node must not erase what is typed
    private bindText(control: FormControl<string | null>, attributeData: IAttributeData) {
        this.unparsedEdits.guardControls(control);
        this.node.bind(control, attributeData.EditorName, {
            fromModel: value => String(control.value ?? '') === (value ?? '') ? control.value : value ?? null,
            changeDetector: this.cdr
        });
    }

    private bindCheckbox(control: FormControl<boolean | null>, attributeData: IAttributeData) {
        this.unparsedEdits.guardControls(control);
        this.node.bind<boolean>(control, attributeData.EditorName, {
            fromModel: value => isFetchXmlTrue(value),
            changeDetector: this.cdr
        });
    }
}
