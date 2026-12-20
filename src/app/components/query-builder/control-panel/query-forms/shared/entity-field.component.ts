import { AsyncPipe } from '@angular/common';
import { ChangeDetectionStrategy, ChangeDetectorRef, Component, DestroyRef, OnInit, inject, input } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { HlmSelectImports } from '@spartan-ng/helm/select';
import { Observable, merge } from 'rxjs';
import { distinctUntilChanged, map, shareReplay, startWith } from 'rxjs/operators';
import { FloatFieldComponent } from '../../../../shared/float-field/float-field.component';
import { AttributeData } from '../../../models/constants/attribute-data';
import { QueryNodeData } from '../../../models/constants/query-node-data';
import { QueryNode } from '../../../models/query-node';
import { isInsideLink } from '../../../services/attribute-services/validators/attributes/column-owner';
import { NodeTreeService } from '../../../services/node-tree.service';
import { UnparsedEditsService } from '../../../services/unparsed-edits.service';
import { bindControlToAttribute } from '../helpers/attribute-binding';
import { EntityChoices, entityChoices, entityFieldText } from '../helpers/entity-choices';
import { FieldErrorComponent } from './field-error.component';
import { FieldErrorsDirective } from './field-errors.directive';
import { FormErrors } from './form-errors';

/**
 * The Entity field of a condition or an order: the link-entity whose column the node uses, or the entity the node
 * belongs to. Changing it changes only `entityname`: the column, the operator and the value stay, and an error
 * marks a column that the new entity does not have.
 */
@Component({
  selector: 'app-entity-field',
  imports: [AsyncPipe, ReactiveFormsModule, HlmSelectImports, FloatFieldComponent, FieldErrorComponent, FieldErrorsDirective],
  styles: [':host { display: block; } :host:empty { display: none; }'],
  template: `
    @if (visible$ | async) {
      @let choices = choices$ | async;
      <div class="flex flex-col gap-1.5">
        <app-float-field label="Entity" for="column-entity" [pin]="true" [appFieldErrors]="errors().field('entityname')"
          [appFieldHint]="choices.notes.length ? 'column-entity-note' : null">
          <hlm-select [formControl]="control" [itemToString]="itemToString">
            <hlm-select-trigger buttonId="column-entity" class="w-full">
              <hlm-select-value class="block truncate" [placeholder]="choices.ownText" />
            </hlm-select-trigger>
            <hlm-select-content *hlmSelectPortal>
              <hlm-select-item value="">
                <div class="flex min-w-0 flex-col">
                  <span class="truncate text-sm">{{ choices.own.label }}</span>
                  <span class="text-xs text-muted-foreground">{{ choices.own.description }}</span>
                </div>
              </hlm-select-item>
              @if (choices.links.length) {
                <hlm-select-separator />
              }
              @for (link of choices.links; track $index) {
                <hlm-select-item [value]="link.value" [disabled]="link.disabled" class="data-disabled:opacity-100">
                  <div class="flex min-w-0 flex-col">
                    <span class="truncate text-sm" [class.text-muted-foreground]="link.disabled">{{ link.label }}</span>
                    <span class="text-xs text-muted-foreground">{{ link.description }}</span>
                  </div>
                </hlm-select-item>
              }
            </hlm-select-content>
          </hlm-select>
        </app-float-field>
        <app-field-error [field]="errors().field('entityname')" />
        @if (choices.notes.length) {
          <div id="column-entity-note" class="flex flex-col gap-1 text-xs text-muted-foreground [overflow-wrap:anywhere]">
            @for (note of choices.notes; track note) {
              <p class="text-xs">{{ note }}</p>
            }
          </div>
        }
      </div>
    }`,
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class EntityFieldComponent implements OnInit {
  private readonly nodeTree = inject(NodeTreeService);
  private readonly unparsedEdits = inject(UnparsedEditsService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly cdr = inject(ChangeDetectorRef);

  readonly node = input.required<QueryNode>();
  /** The errors of the form. Its layout holds `entityname` and `attribute`. */
  readonly errors = input.required<FormErrors>();

  readonly control = new FormControl('');

  choices$: Observable<EntityChoices>;
  /** Once the field is shown it stays, so that clearing the value does not take it away under the focus. */
  visible$: Observable<boolean>;

  private choices: EntityChoices;
  private shown = false;

  readonly itemToString = (value: string): string => this.choices && this.node() ? entityFieldText(value, this.choices, this.node()) : value;

  ngOnInit(): void {
    const node = this.node();
    const attributeData = node.tagName === QueryNodeData.Order.TagName ? AttributeData.Order.Entity : AttributeData.Condition.Entity;

    this.unparsedEdits.guardControls(this.control);
    bindControlToAttribute(this.control, node, attributeData, this.destroyRef, { changeDetector: this.cdr });

    // The Attribute error that follows a change of Entity shows at once, not after the user has left Attribute
    this.control.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.errors().reveal('attribute'));

    // The links are other nodes: only the tree reports that one is added, removed, renamed or retyped
    this.choices$ = merge(this.nodeTree.treeChanged$, node.attributes$).pipe(
      startWith(null),
      map(() => entityChoices(node)),
      distinctUntilChanged((a, b) => JSON.stringify(a) === JSON.stringify(b)),
      shareReplay({ bufferSize: 1, refCount: true })
    );
    this.choices$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(choices => this.choices = choices);

    this.visible$ = this.choices$.pipe(
      map(choices => {
        this.shown = this.shown || !!this.control.value || (choices.links.length > 0 && !isInsideLink(node));
        return this.shown;
      }),
      distinctUntilChanged()
    );
  }
}
