import { FloatFieldComponent } from '../../../../../shared/float-field/float-field.component';

import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { QueryNode } from '../../../../models/query-node';
import { MultiValueNodesService } from '../../../../services/multi-value-nodes.service';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { NgIcon } from '@ng-icons/core';
import { HlmInputGroupImports } from '@spartan-ng/helm/input-group';
import { AsyncPipe } from '@angular/common';
import { FieldErrorComponent } from '../../shared/field-error.component';
import { FieldErrorsDirective } from '../../shared/field-errors.directive';
import { FormErrors } from '../../shared/form-errors';
import { UnparsedEditsService } from '../../../../services/unparsed-edits.service';

/** Input for the values of In, Between and the like; each value becomes a value node of the condition. */
@Component({
    imports: [
        AsyncPipe,
        FieldErrorComponent,
        FieldErrorsDirective,
        FloatFieldComponent,
        NgIcon,
        HlmInputGroupImports,
        HlmButtonImports,
        ReactiveFormsModule
    ],
    selector: 'app-multi-value-form',
    templateUrl: './multi-value-form.component.html',
    styleUrls: ['./multi-value-form.component.css'],
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class MultiValueFormComponent {
    private multiValueNodesService = inject(MultiValueNodesService);
    private unparsedEdits = inject(UnparsedEditsService);

    readonly selectedNode = input<QueryNode>(undefined);
    readonly errors = input.required<FormErrors>();

    multiValueControl = new FormControl('');

    constructor() {
        this.unparsedEdits.guardControls(this.multiValueControl);
    }

    onMultiValueBlur(): void {
        this.processMultiValues();
    }

    onMultiValueEnter(event: Event): void {
        event.preventDefault();
        this.processMultiValues();
    }

    private processMultiValues(): void {
        const values = this.multiValueControl.value;
        this.multiValueControl.setValue('', { emitEvent: false });
        this.unparsedEdits.run(() => this.multiValueNodesService.processMultiValues(this.selectedNode(), values));
    }
}
