import { FloatFieldComponent } from '../../../../../shared/float-field/float-field.component';
import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { BehaviorSubject, Observable, Subject, combineLatest, throwError } from 'rxjs';
import { catchError, distinctUntilChanged, map } from 'rxjs/operators';
import { SessionStore } from 'src/app/services/session-store';
import { FilterStaticData } from '../../../../models/constants/ui/filter-static-data';
import { AttributeType } from '../../../../models/constants/dataverse/attribute-types';
import { BooleanEntityService } from '../../../../services/entity-services/boolean-entity.service';
import { PicklistEntityService } from '../../../../services/entity-services/picklist-entity.service';
import { StatusEntityService } from '../../../../services/entity-services/status-entity.service';
import { OperatorValueBaseFormComponent } from '../../operator-value-base-form.component';
import { MultiValueFormComponent } from '../multi-value-form/multi-value-form.component';
import { clearAndFocus } from '../../helpers/clear-field';
import { conditionEntityMetadata$, entityNameIsValid$ } from '../../helpers/entity-metadata';
import { OptionLabelPipe, SelectOption, sameOptionValue } from '../../helpers/option-label.pipe';
import { OperatorSelectComponent } from '../../shared/operator-select.component';
import { FieldErrorComponent } from '../../shared/field-error.component';
import { FieldErrorsDirective } from '../../shared/field-errors.directive';
import { FormsModule, ReactiveFormsModule } from '@angular/forms';
import { CommonModule } from '@angular/common';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { NgIcon } from '@ng-icons/core';
import { HlmSelectImports } from '@spartan-ng/helm/select';
import { HlmSpinner } from '@spartan-ng/helm/spinner';

/** Where the options of the value come from: the attribute is a picklist, a state or status, or a boolean. */
export type OptionSource = 'picklist' | 'status' | 'boolean';

/** Why the list of options is empty. */
export type EmptyOptionsReason = 'no-environment' | 'invalid-entity' | 'load-failed' | 'no-options';

/** Operator and a value chosen from the options of the attribute: picklist, state, status and boolean attributes. */
@Component({
    imports: [
        FloatFieldComponent,
        OptionLabelPipe,
        OperatorSelectComponent,
        FieldErrorComponent,
        FieldErrorsDirective,
        NgIcon,
        HlmButtonImports,
        HlmSpinner,
        HlmSelectImports,
        CommonModule,
        ReactiveFormsModule,
        MultiValueFormComponent,
        FormsModule
    ],
    selector: 'app-option-value-form',
    templateUrl: './option-value-form.component.html',
    styles: [`
    .form-container {
      display: flex;
      flex-direction: column;
      gap: 1rem;
    }

    .option-content {
      display: flex;
      flex-direction: column;
      padding: 4px 0;
    }

    .option-label {
      font-weight: var(--font-weight-medium);
    }

    .option-value {
      font-size: 0.85em;
      color: var(--muted-foreground);
    }
  `],
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class OptionValueFormComponent extends OperatorValueBaseFormComponent {
  readonly clearAndFocus = clearAndFocus;
  private picklistService = inject(PicklistEntityService);
  private statusService = inject(StatusEntityService);
  private booleanService = inject(BooleanEntityService);
  private session = inject(SessionStore);

  readonly sameOptionValue = sameOptionValue;

  readonly source = input.required<OptionSource>();

  options$: Observable<SelectOption[]>;
  readonly isLoading$ = new BehaviorSubject<boolean>(false);
  /** True when the last load of the options failed: an empty list then means "not loaded", not "no options". */
  readonly loadFailed$ = new BehaviorSubject<boolean>(false);

  /** The reason shown when the list is empty and not loading. The first one that holds wins: no environment, no valid parent entity, a failed load. */
  emptyReason$: Observable<EmptyOptionsReason>;

  get filterOperators() {
    return this.source() === 'boolean' ? FilterStaticData.FilterBooleanOperators : FilterStaticData.FilterPickListOperators;
  }

  protected override initializeForm() {
    super.initializeForm();
    this.setupOptions();
    this.setupEmptyReason();
  }

  private setupEmptyReason() {
    this.emptyReason$ = combineLatest([
      this.session.environment$.pipe(map(environment => !!environment)),
      entityNameIsValid$(this.selectedNode().getParentEntity()),
      this.loadFailed$
    ]).pipe(
      map(([hasEnvironment, entityIsValid, loadFailed]): EmptyOptionsReason =>
        !hasEnvironment ? 'no-environment' : !entityIsValid ? 'invalid-entity' : loadFailed ? 'load-failed' : 'no-options'),
      distinctUntilChanged()
    );
  }

  private setupOptions() {
    this.options$ = conditionEntityMetadata$<SelectOption[]>(this.selectedNode(), {
      load: (entityName, loading) => this.loadOptions(entityName, loading),
      empty: [],
      loading$: this.isLoading$,
      retryOn$: this.retryOn$()
    }).pipe(
      // The values are text, as in the query: a number 0 would count as an empty value
      map(options => options.map(option => ({ ...option, value: String(option.value) }))),
      takeUntilDestroyed(this.destroyRef));
  }

  private loadOptions(entityName: string, loading?: Subject<boolean>): Observable<SelectOption[]> {
    this.loadFailed$.next(false);
    return this.requestOptions(entityName, loading).pipe(
      catchError(error => {
        this.loadFailed$.next(true);
        return throwError(() => error);
      }));
  }

  private requestOptions(entityName: string, loading?: Subject<boolean>): Observable<SelectOption[]> {
    switch (this.source()) {
      case 'boolean':
        return this.booleanService.getBooleanValues(entityName, this.attributeValue(), loading).pipe(
          map(options => options ? [options.true, options.false] : []));
      case 'status':
        return this.statusService.getStateOrStatusCodeValues(entityName, this.attributeValue(), loading);
      default:
        return this.picklistService.getOptions(entityName, this.attributeValue(), AttributeType.PICKLIST, loading);
    }
  }

  private retryOn$(): Observable<unknown> {
    switch (this.source()) {
      case 'boolean': return this.booleanService.changes$;
      case 'status': return this.statusService.changes$;
      default: return this.picklistService.changes$;
    }
  }
}
