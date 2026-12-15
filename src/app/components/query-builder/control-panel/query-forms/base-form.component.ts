import { Component, ChangeDetectionStrategy, ChangeDetectorRef, inject } from '@angular/core';
import { IAttributeData } from '../../models/constants/attribute-data';
import { NodeAttribute } from '../../models/node-attribute';
import { QueryNode } from '../../models/query-node';
@Component({
    template: '',
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class BaseFormComponent {

    /** Lets a form that follows its node without events (OnPush) show the new values. */
    protected readonly formCdr = inject(ChangeDetectorRef);
    
    protected getAttribute(attributeData: IAttributeData, selectedNode: QueryNode): NodeAttribute | undefined {
        return selectedNode?.findAttribute(attributeData.EditorName);
    }

    protected updateAttribute(attributeData: IAttributeData, selectedNode: QueryNode, value: string): void {
        selectedNode?.setAttribute(attributeData, value);
    }
} 