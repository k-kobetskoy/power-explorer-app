import { FloatFieldComponent } from '../../../../shared/float-field/float-field.component';
import { isFetchXmlTrue } from 'src/app/components/query-builder/models/fetch-xml-boolean';
import { AsyncPipe, NgTemplateOutlet } from '@angular/common';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { STATUS_ICONS } from '../../../../shared/status-icons';
import { Observable } from 'rxjs';
import { Component, ChangeDetectionStrategy, ChangeDetectorRef, DestroyRef, OnInit, inject, input } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { QueryNode } from '../../../models/query-node';
import { AttributeData, IAttributeData } from '../../../models/constants/attribute-data';

import { FormShellComponent } from '../shared/form-shell.component';
import { HlmSelectImports } from '@spartan-ng/helm/select';
import { HlmInputGroupImports } from '@spartan-ng/helm/input-group';
import { HlmLabel } from '@spartan-ng/helm/label';
import { HlmCheckbox } from '@spartan-ng/helm/checkbox';
import { HlmAccordionImports } from '@spartan-ng/helm/accordion';
import { OptionLabelPipe } from '../helpers/option-label.pipe';
import { attributeError$, bindControlToAttribute } from '../helpers/attribute-binding';

@Component({
    imports: [
        AsyncPipe,
        NgIcon,
        NgTemplateOutlet,
        FloatFieldComponent,
        OptionLabelPipe,
        HlmLabel,
        HlmAccordionImports,
        HlmCheckbox,
        HlmInputGroupImports,
        HlmSelectImports,
        ReactiveFormsModule,
        FormShellComponent
    ],
    selector: 'app-root-form',
    templateUrl: './root-form.component.html',
    styleUrls: ['./root-form.component.css'],
    providers: [provideIcons({ ...STATUS_ICONS })],
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class RootFormComponent implements OnInit {
  private destroyRef = inject(DestroyRef);
  private cdr = inject(ChangeDetectorRef);

  readonly dataSourceOptions = [{ value: '', label: '--' }, { value: 'retained', label: 'Retained (long-term retention)' }, { value: 'bin', label: 'Deleted (recycle bin)' }];

    readonly selectedNode = input<QueryNode>(undefined);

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

    topError$: Observable<string>;
    recordsPerPageError$: Observable<string>;
    pageError$: Observable<string>;

    ngOnInit() {
        this.topError$ = attributeError$(this.selectedNode(), AttributeData.Root.Top, this.destroyRef);
        this.recordsPerPageError$ = attributeError$(this.selectedNode(), AttributeData.Root.RecordsPerPage, this.destroyRef);
        this.pageError$ = attributeError$(this.selectedNode(), AttributeData.Root.Page, this.destroyRef);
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

        this.advancedOpened = !!this.pagingCookieFormControl.value || !!this.dataSourceFormControl.value || this.useRawOrderByFormControl.value;
    }

    // A number input holds a number while the node holds its text: the same number is not a change
    private bindText(control: FormControl<string>, attributeData: IAttributeData) {
        bindControlToAttribute(control, this.selectedNode(), attributeData, this.destroyRef, {
            fromModel: value => value !== null && String(control.value) === value ? control.value : value,
            changeDetector: this.cdr
        });
    }

    private bindCheckbox(control: FormControl<boolean>, attributeData: IAttributeData) {
        bindControlToAttribute<boolean>(control, this.selectedNode(), attributeData, this.destroyRef, {
            fromModel: value => isFetchXmlTrue(value),
            toModel: value => value.toString(),
            changeDetector: this.cdr
        });
    }
}
