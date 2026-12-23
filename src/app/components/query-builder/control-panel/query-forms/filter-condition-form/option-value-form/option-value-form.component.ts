import { FloatFieldComponent } from '../../../../../shared/float-field/float-field.component';
import { ChangeDetectionStrategy, Component, Injector, afterNextRender, inject, input } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { BehaviorSubject, Observable, Subject, combineLatest, throwError } from 'rxjs';
import { catchError, distinctUntilChanged, map } from 'rxjs/operators';
import { SessionStore } from 'src/app/services/session-store';
import { BooleanEntityService } from '../../../../services/entity-services/boolean-entity.service';
import { PicklistEntityService } from '../../../../services/entity-services/picklist-entity.service';
import { StatusEntityService } from '../../../../services/entity-services/status-entity.service';
import { FilterStaticData } from '../../../../models/constants/ui/filter-static-data';
import { OperatorValueBaseFormComponent } from '../../operator-value-base-form.component';
import { MultiValueFormComponent } from '../multi-value-form/multi-value-form.component';
import { OptionMultiSelectComponent } from './option-multi-select.component';
import { clearAndFocus } from '../../helpers/clear-field';
import { columnOwnerIsValid$, columnOwnerMetadata$ } from '../../helpers/entity-metadata';
import { OptionLabelPipe, SelectOption, sameBooleanOptionValue, sameOptionValue } from '../../helpers/option-label.pipe';
import { OperatorSelectComponent } from '../../shared/operator-select.component';
import { FieldErrorComponent } from '../../shared/field-error.component';
import { FieldErrorsDirective } from '../../shared/field-errors.directive';
import { CompareModeToggleComponent } from '../../shared/compare-mode-toggle.component';
import { ValueOfFieldComponent } from '../../shared/valueof-field.component';
import { FormsModule, ReactiveFormsModule } from '@angular/forms';
import { CommonModule } from '@angular/common';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { NgIcon } from '@ng-icons/core';
import { HlmSelectImports } from '@spartan-ng/helm/select';
import { HlmSpinner } from '@spartan-ng/helm/spinner';
import { CenterHighlightedOptionDirective } from '../../helpers/center-highlighted-option.directive';

/** The id of the field of the codes, in MultiValueFormComponent. */
const MULTI_VALUES_ID = 'multi-values';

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
        CompareModeToggleComponent,
        ValueOfFieldComponent,
        NgIcon,
        HlmButtonImports,
        HlmSpinner,
        HlmSelectImports,
        CommonModule,
        ReactiveFormsModule,
        MultiValueFormComponent,
        OptionMultiSelectComponent,
        CenterHighlightedOptionDirective,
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
  private injector = inject(Injector);

  /** How a value of the query is matched to an option: a Boolean also takes `true` and `false`. */
  get sameOptionValue() {
    return this.source() === 'boolean' ? sameBooleanOptionValue : sameOptionValue;
  }

  readonly source = input.required<OptionSource>();

  /** The user asked to type the codes. Only this open form knows: the node and the next open do not. */
  enterCodes = false;

  options$: Observable<SelectOption[]>;
  readonly isLoading$ = new BehaviorSubject<boolean>(false);
  /** True when the last load of the options failed: an empty list then means "not loaded", not "no options". */
  readonly loadFailed$ = new BehaviorSubject<boolean>(false);

  /** The reason shown when the list is empty and not loading. The first one that holds wins: no environment, no valid entity of the column, a failed load. */
  emptyReason$: Observable<EmptyOptionsReason>;

  protected override initializeForm() {
    super.initializeForm();
    this.setupOptions();
    this.setupEmptyReason();
  }

  /** In and Not In take their values from a list of options; the operators with two values keep the field of the codes. */
  picksFromList(operator: string): boolean {
    return !FilterStaticData.isTwoValueOperator(operator);
  }

  /**
   * The list, while the options are there or on their way. The codes when the user asked for them, or when there are no
   * options. A field of codes that has the focus stays, also when the options come: the list returns after the user has left it.
   */
  showsList(options: SelectOption[] | null, loading: boolean): boolean {
    if (this.enterCodes) {
      return false;
    }
    return options?.length ? document.activeElement?.id !== MULTI_VALUES_ID : loading;
  }

  /** The reason the values are typed. Null when the user chose to type them. */
  codesNote(options: SelectOption[] | null, reason: EmptyOptionsReason | null): string | null {
    if (options?.length) {
      return null;
    }
    switch (reason) {
      case 'no-environment': return 'Connect to an environment to choose from the options, or enter the codes.';
      case 'invalid-entity': return 'Choose a valid entity to see the options, or enter the codes.';
      case 'load-failed': return 'Could not load the options. Reload to try again, or enter the codes.';
      default: return 'This choice has no options. You can still enter codes.';
    }
  }

  switchTo(codes: boolean): void {
    // A field that keeps the focus keeps the codes on the screen
    document.getElementById(MULTI_VALUES_ID)?.blur();
    this.enterCodes = codes;
    this.cdr.markForCheck();
    afterNextRender(() => document.getElementById(codes ? MULTI_VALUES_ID : this.source() + '-values')?.focus(), { injector: this.injector });
  }

  /** The list may come back now: the focus has left the field of the codes. */
  onCodesFocusOut(): void {
    this.cdr.markForCheck();
  }

  private setupEmptyReason() {
    this.emptyReason$ = combineLatest([
      this.session.environment$.pipe(map(environment => !!environment)),
      columnOwnerIsValid$(this.checks, this.store.tree$, this.nodeId()),
      this.loadFailed$
    ]).pipe(
      map(([hasEnvironment, entityIsValid, loadFailed]): EmptyOptionsReason =>
        !hasEnvironment ? 'no-environment' : !entityIsValid ? 'invalid-entity' : loadFailed ? 'load-failed' : 'no-options'),
      distinctUntilChanged()
    );
  }

  private setupOptions() {
    this.options$ = columnOwnerMetadata$<SelectOption[]>(this.checks, this.store.tree$, this.nodeId(), {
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
        return this.picklistService.getOptions(entityName, this.attributeValue(), this.attributeType(), loading);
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
