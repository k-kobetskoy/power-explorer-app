import { AsyncPipe } from '@angular/common';
import { ChangeDetectionStrategy, ChangeDetectorRef, Component, DestroyRef, OnInit, inject, input } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { HlmSelectImports } from '@spartan-ng/helm/select';
import { Observable, combineLatest } from 'rxjs';
import { distinctUntilChanged, filter, map, shareReplay, tap } from 'rxjs/operators';
import { FloatFieldComponent } from '../../../../shared/float-field/float-field.component';
import { ModelNode } from '../../../core/model-node';
import { indexOf } from '../../../core/tree-index';
import { AttributeNames } from '../../../models/constants/attribute-names';
import { UnparsedEditsService } from '../../../services/unparsed-edits.service';
import { QueryStore } from '../../../store/query-store';
import { EntityChoices, entityChoices, entityFieldText } from '../helpers/entity-choices';
import { NodeBinding } from '../helpers/node-binding';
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
  private readonly store = inject(QueryStore);
  private readonly unparsedEdits = inject(UnparsedEditsService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly cdr = inject(ChangeDetectorRef);

  readonly nodeId = input.required<string>();
  /** The errors of the form. Its layout holds `entityname` and `attribute`. */
  readonly errors = input.required<FormErrors>();

  readonly control = new FormControl('');

  choices$: Observable<EntityChoices>;
  /** Once the field is shown it stays, so that clearing the value does not take it away under the focus. */
  visible$: Observable<boolean>;

  private tree: ModelNode;
  private choices: EntityChoices;
  private shown = false;

  readonly itemToString = (value: string): string => {
    const index = this.tree && indexOf(this.tree);
    const node = index?.byId.get(this.nodeId());
    return this.choices && node ? entityFieldText(value, this.choices, index, node) : value;
  };

  ngOnInit(): void {
    const id = this.nodeId();

    this.unparsedEdits.guardControls(this.control);
    new NodeBinding(this.store, id, this.destroyRef).bind(this.control, AttributeNames.conditionEntity, { changeDetector: this.cdr });

    // The Attribute error that follows a change of Entity shows at once, not after the user has left Attribute
    this.control.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.errors().reveal('attribute'));

    this.choices$ = this.store.tree$.pipe(
      tap(tree => this.tree = tree),
      map(indexOf),
      filter(index => index.byId.has(id)),
      map(index => entityChoices(index, index.byId.get(id)!)),
      distinctUntilChanged((a, b) => JSON.stringify(a) === JSON.stringify(b)),
      shareReplay({ bufferSize: 1, refCount: true })
    );
    this.choices$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(choices => this.choices = choices);

    this.visible$ = combineLatest([this.choices$, this.store.attribute$(id, AttributeNames.conditionEntity)]).pipe(
      map(([choices, entityName]) => {
        this.shown = this.shown || !!entityName || choices.links.length > 0;
        return this.shown;
      }),
      distinctUntilChanged()
    );
  }
}
