// ControlPanelComponent - Added to fix component declaration issue
import { NodeTreeService } from '../services/node-tree.service';
import { Component, ChangeDetectionStrategy, DestroyRef, ElementRef, Injector, afterNextRender, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Observable } from 'rxjs';
import { QueryNodeData } from '../models/constants/query-node-data';
import { QueryNode } from '../models/query-node';
import { CommonModule } from '@angular/common';
import { EntityFormComponent } from './query-forms/entity-form/entity-form.component';
import { FilterConditionFormComponent } from './query-forms/filter-condition-form/filter-condition-form.component';
import { FilterFormComponent } from './query-forms/filter-form/filter-form.component';
import { OrderFormComponent } from './query-forms/order-form/order-form.component';
import { LinkEntityFormComponent } from './query-forms/link-entity-form/link-entity-form.component';
import { AttributeFormComponent } from './query-forms/attribute-form/attribute-form.component';
import { ValueFormComponent } from './query-forms/value-form/value-form.component';
import { AllAttributesFormComponent } from './query-forms/all-attributes-form/all-attributes-form.component';
import { RootFormComponent } from './query-forms/root-form/root-form.component';
import { BuilderUiEventsService } from '../services/builder-ui-events.service';

/** The fields a person types in or picks from; the first one in the form body is where the focus goes. */
const FIELD_SELECTOR = '.form-body input:not([type=hidden]):not([disabled]):not([readonly]), .form-body textarea:not([disabled]):not([readonly]), .form-body select:not([disabled]), .form-body [role=combobox]:not([disabled])';


@Component({
    imports: [
        CommonModule,
        EntityFormComponent,
        RootFormComponent,
        AttributeFormComponent,
        FilterFormComponent,
        FilterConditionFormComponent,
        LinkEntityFormComponent,
        OrderFormComponent,
        ValueFormComponent,
        AllAttributesFormComponent
    ],
    selector: 'app-control-panel',
    templateUrl: './control-panel.component.html',
    styleUrls: ['./control-panel.component.css'],
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class ControlPanelComponent {
  private nodeTreeProcessorService = inject(NodeTreeService);


  selectedNode$: Observable<QueryNode>;
  nodeTypes = QueryNodeData;

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  constructor() {
    this.selectedNode$ = this.nodeTreeProcessorService.selectedNode$

    inject(BuilderUiEventsService).formFocus$.pipe(takeUntilDestroyed(inject(DestroyRef))).subscribe(() => this.focusFirstField());
  }

  // The form of the new node is drawn after the selection changes, and some of its fields a moment later: try again once
  private focusFirstField() {
    const focus = () => {
      const field = this.host.nativeElement.querySelector<HTMLElement>(FIELD_SELECTOR);
      field?.focus();
      return !!field;
    };
    afterNextRender(() => {
      if (!focus()) setTimeout(focus, 50);
    }, { injector: this.injector });
  }

}