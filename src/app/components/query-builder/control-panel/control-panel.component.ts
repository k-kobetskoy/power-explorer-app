// ControlPanelComponent - Added to fix component declaration issue
import { Component, ChangeDetectionStrategy, DestroyRef, ElementRef, Injector, afterNextRender, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Observable } from 'rxjs';
import { distinctUntilChanged, map } from 'rxjs/operators';
import { indexOf } from '../core/tree-index';
import { QueryNodeData } from '../models/constants/query-node-data';
import { NODE_TYPES } from '../models/node-types';
import { QueryStore } from '../store/query-store';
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
import { BuilderUiEventsService, FormFocusTarget } from '../services/builder-ui-events.service';
import { UnparsedEditsService } from '../services/unparsed-edits.service';

/** The fields a person types in or picks from; the first one in the form body is where the focus goes. */
const FIELD_SELECTOR = '.form-body input:not([type=hidden]):not([disabled]):not([readonly]), .form-body textarea:not([disabled]):not([readonly]), .form-body select:not([disabled]), .form-body [role=combobox]:not([disabled])';


/** What one form is made for. The query of another epoch gets a new form, also for a node with the same id. */
interface SelectedForm {
  key: string;
  nodeId: string;
  nodeName: string;
}

function isEmptyTextField(field: HTMLElement): boolean {
  return (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) && field.value === '';
}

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
  private readonly store = inject(QueryStore);

  selected$: Observable<SelectedForm>;
  nodeTypes = QueryNodeData;

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  private readonly unparsedEdits = inject(UnparsedEditsService);

  constructor() {
    // Both halves of the key from one state: from two streams the form would be made twice
    this.selected$ = this.store.state$.pipe(
      map(({ tree, selectedId, epoch }): SelectedForm => ({
        key: `${epoch}:${selectedId}`,
        nodeId: selectedId,
        nodeName: NODE_TYPES[indexOf(tree).byId.get(selectedId)!.tag].label
      })),
      distinctUntilChanged((a, b) => a.key === b.key)
    );

    inject(BuilderUiEventsService).formFocus$.pipe(takeUntilDestroyed(inject(DestroyRef))).subscribe(target => this.focusField(target));
  }

  // The form of the new node is drawn after the selection changes, and some of its fields a moment later: try again once.
  // A field that is gone (the form was rebuilt without it) leaves the focus on the tree, never on the page.
  private focusField(target: FormFocusTarget) {
    const focus = () => {
      const field = this.findField(target);
      field?.focus();
      return !!field;
    };
    afterNextRender(() => {
      if (focus()) return;
      // eslint-disable-next-line no-restricted-globals -- waits for a field that is drawn late
      setTimeout(() => {
        if (!focus() && typeof target === 'object') this.unparsedEdits.focusTree$.next();
      }, 50);
    }, { injector: this.injector });
  }

  private findField(target: FormFocusTarget): HTMLElement | null {
    const root = this.host.nativeElement;
    const byId = (id: string) => root.querySelector<HTMLElement>(`[id="${CSS.escape(id)}"]`);
    if (typeof target === 'object') {
      const field = byId(target.id);
      // A disabled field takes no focus: the form may name the one that stands in for it
      if (!field?.matches(':disabled')) return field;
      const standIn = field.closest<HTMLElement>('[data-focus-stand-in]')?.dataset['focusStandIn'];
      return standIn ? byId(standIn) : null;
    }

    const fields = Array.from(root.querySelectorAll<HTMLElement>(FIELD_SELECTOR));
    if (target === 'first') return fields[0] ?? null;
    return fields.find(isEmptyTextField) ?? fields[0] ?? null;
  }

}