import { FloatFieldComponent } from '../../../../../shared/float-field/float-field.component';

import { ChangeDetectionStrategy, Component, Input, OnChanges } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { QueryNode } from '../../../../models/query-node';
import { MultiValueNodesService } from '../../../../services/multi-value-nodes.service';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { NgIcon } from '@ng-icons/core';
import { HlmInputGroupImports } from '@spartan-ng/helm/input-group';

/** Input for the values of In, Between and the like; each value becomes a value node of the condition. */
@Component({
    imports: [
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
export class MultiValueFormComponent implements OnChanges {
    @Input() selectedNode: QueryNode;

    multiValueControl = new FormControl('');

    constructor(private multiValueNodesService: MultiValueNodesService) { }

    // The form is reused: text typed for the previous node must not stay
    ngOnChanges() {
        this.multiValueControl.reset('', { emitEvent: false });
    }

    onMultiValueBlur(): void {
        this.processMultiValues();
    }

    onMultiValueEnter(event: Event): void {
        event.preventDefault();
        this.processMultiValues();
    }

    private processMultiValues(): void {
        this.multiValueNodesService.processMultiValues(this.selectedNode, this.multiValueControl.value);
        this.multiValueControl.setValue('', { emitEvent: false });
    }
}
