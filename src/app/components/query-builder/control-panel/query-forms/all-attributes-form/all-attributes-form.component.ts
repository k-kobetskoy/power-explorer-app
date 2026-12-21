import { AsyncPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, inject, input } from '@angular/core';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import { QueryNode } from '../../../models/query-node';
import { FormErrors, FormErrorsFactory } from '../shared/form-errors';
import { UnplacedErrorsComponent } from '../shared/unplaced-errors.component';

/** The panel of an All Attributes node: it has no input, so it says what the node does, or what is wrong with it. */
@Component({
  selector: 'app-all-attributes-form',
  imports: [AsyncPipe, UnplacedErrorsComponent],
  template: `
    <div class="p-4 text-sm">
      @if (hasErrors$ | async) {
        <app-unplaced-errors [errors]="errors" />
      } @else {
        <p class="text-muted-foreground">Returns all columns of this entity.</p>
      }
    </div>`,
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class AllAttributesFormComponent implements OnInit {
  private destroyRef = inject(DestroyRef);
  private formErrors = inject(FormErrorsFactory);

  readonly selectedNode = input.required<QueryNode>();

  errors: FormErrors;
  hasErrors$: Observable<boolean>;

  ngOnInit() {
    this.errors = this.formErrors.create(this.selectedNode(), {}, this.destroyRef);
    this.hasErrors$ = this.errors.unplaced$.pipe(map(messages => messages.length > 0));
  }
}
