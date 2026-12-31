import { FloatFieldComponent } from '../../../../../shared/float-field/float-field.component';
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, ElementRef, inject, input, viewChild } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { provideIcons } from '@ng-icons/core';
import { lucideSearch } from '@ng-icons/lucide';
import { Observable, combineLatest, of } from 'rxjs';
import { map, shareReplay, switchMap } from 'rxjs/operators';
import { AttributeNames } from '../../../../models/constants/attribute-names';
import { FilterStaticData } from '../../../../models/constants/ui/filter-static-data';
import { FilterOperatorTypes } from '../../../../models/constants/ui/option-set-types';
import { recordIdOf, valueInputFor, valueKindFor } from '../../../../models/constants/value-format';
import { EntityEntityService } from '../../../../services/entity-services/entity-entity.service';
import { AttributeEntityService } from '../../../../services/entity-services/attribute-entity.service';
import { NamedRecord, RecordService } from '../../../../services/entity-services/record.service';
import { RecordColumn, recordColumn$ } from '../record-picker/record-column';
import { RecordPickerComponent } from '../record-picker/record-picker.component';
import { RecordPick } from '../record-picker/record-search.component';
import { OperatorValueBaseFormComponent } from '../../operator-value-base-form.component';
import { MultiValueFormComponent } from '../multi-value-form/multi-value-form.component';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { NgIcon } from '@ng-icons/core';
import { HlmInputGroupImports } from '@spartan-ng/helm/input-group';
import { DateTimeLocalValueAccessor } from './date-time-local-value';
import { OperatorSelectComponent } from '../../shared/operator-select.component';
import { clearAndFocus, focusKeepingListClosed, returnFocusToAfterQuestion } from '../../helpers/clear-field';
import { setAttribute } from '../../../../core/field-commands';
import { attributeValue } from '../../../../core/model-node';
import { indexOf } from '../../../../core/tree-index';
import { FieldErrorComponent } from '../../shared/field-error.component';
import { FieldErrorsDirective } from '../../shared/field-errors.directive';
import { CompareModeToggleComponent } from '../../shared/compare-mode-toggle.component';
import { ValueOfFieldComponent } from '../../shared/valueof-field.component';

export type ScalarFilterType = typeof FilterOperatorTypes.NUMBER | typeof FilterOperatorTypes.ID | typeof FilterOperatorTypes.DATE_TIME;

const SCALAR_FILTERS = {
  [FilterOperatorTypes.NUMBER]: {
    inputType: 'text', placeholder: 'Enter numeric value'
  },
  [FilterOperatorTypes.ID]: {
    inputType: 'text', placeholder: 'Enter GUID or ID value'
  },
  [FilterOperatorTypes.DATE_TIME]: {
    inputType: 'datetime-local', placeholder: 'Choose a date and time'
  },
};

/** Operator and a value typed into one input: number, id and date-time attributes. */
@Component({
    imports: [
        FloatFieldComponent,
        OperatorSelectComponent,
        FieldErrorComponent,
        FieldErrorsDirective,
        CompareModeToggleComponent,
        ValueOfFieldComponent,
        NgIcon,
        HlmInputGroupImports,
        HlmButtonImports,
        CommonModule,
        ReactiveFormsModule,
        MultiValueFormComponent,
        DateTimeLocalValueAccessor,
        RecordPickerComponent
    ],
    providers: [provideIcons({ lucideSearch })],
    selector: 'app-scalar-value-form',
    templateUrl: './scalar-value-form.component.html',
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class ScalarValueFormComponent extends OperatorValueBaseFormComponent {
  private readonly records = inject(RecordService);
  private readonly columnSources = {
    checks: this.checks, store: this.store, attributes: inject(AttributeEntityService), entities: inject(EntityEntityService)
  };

  readonly clearAndFocus = clearAndFocus;
  readonly filterType = input.required<ScalarFilterType>();

  readonly picker = viewChild(RecordPickerComponent);
  private readonly valueBox = viewChild('valueBox', { read: ElementRef<HTMLElement> });

  /** The records the column takes, null when it takes none. */
  records$: Observable<RecordColumn | null> = of(null);
  /** The record of the value, once its name is known. */
  record$: Observable<NamedRecord & { showTable: boolean } | null> = of(null);

  override ngOnInit() {
    super.ngOnInit();
    if (this.filterType() === FilterOperatorTypes.ID) {
      this.followRecords();
    }
  }

  private followRecords() {
    this.records$ = recordColumn$(this.columnSources, this.nodeId(), this.attributeValue(), this.attributeType())
      .pipe(shareReplay({ bufferSize: 1, refCount: true }));

    this.record$ = combineLatest([
      this.records$,
      this.store.attribute$(this.nodeId(), AttributeNames.conditionValue),
      this.store.attribute$(this.nodeId(), AttributeNames.uiType)
    ]).pipe(
      switchMap(([column, value, uitype]) => {
        const id = recordIdOf(value ?? '');
        if (!id || column?.state !== 'ready') return of(null);

        return this.records.namesOf(column.tables, [{ id, uitype }]).pipe(map(found => {
          const record = found.get(id);
          return record ? { ...record, showTable: column.tables.length > 1 } : null;
        }));
      })
    );
  }

  /** The record of the value, as the search marks it. */
  get selectedRecords(): ReadonlySet<string> {
    const id = recordIdOf(String(this.valueFormControl.value ?? ''));
    return new Set(id ? [id] : []);
  }

  /** The table the query names for the record, also while its name is not known. */
  get uiType(): string | undefined {
    const node = indexOf(this.store.state.tree).byId.get(this.nodeId());
    return node && attributeValue(node, AttributeNames.uiType);
  }

  /** The column, while the operator takes a record id: only then is there a search. */
  searchable(column: RecordColumn | null): RecordColumn | null {
    return valueKindFor(this.operator ?? '', this.attributeType()) === 'guid' ? column : null;
  }

  openSearch(text = '') {
    this.picker()?.open(this.valueBox()!.nativeElement, text);
  }

  toggleSearch() {
    const picker = this.picker()!;
    if (picker.isOpen) {
      picker.dismiss();
    } else {
      const value = String(this.valueFormControl.value ?? '').trim();
      this.openSearch(recordIdOf(value) ? '' : value);
    }
  }

  onValueKeydown(event: KeyboardEvent) {
    const value = String(this.valueFormControl.value ?? '').trim();
    const asked = event.key === 'ArrowDown' && event.altKey;
    const searched = event.key === 'Enter' && !event.ctrlKey && !event.metaKey && !!value && !recordIdOf(value);
    if (asked || searched) {
      event.preventDefault();
      // Not an Enter that leaves the field: its format error would show under the open search
      event.stopPropagation();
      this.openSearch(recordIdOf(value) ? '' : value);
    }
  }

  /** A move into the search is not leaving the field. */
  onValueFocusOut(event: FocusEvent) {
    const target = event.relatedTarget as Element | null;
    const field = event.currentTarget as HTMLElement;
    if (target && (field.contains(target) || target.closest('[data-record-picker]'))) return;

    this.errors().field(AttributeNames.conditionValue).leave();
  }

  onSearchClosed() {
    // The popover reports late, when the focus is already where it went
    if (!this.valueBox()?.nativeElement.contains(document.activeElement)) {
      this.errors().field(AttributeNames.conditionValue).leave();
    }
  }

  onRecordPicked(column: RecordColumn, { table, record }: RecordPick) {
    this.records.remember(column.key, table, record);
    const input = document.getElementById('scalar-value');
    this.picker()!.close();
    returnFocusToAfterQuestion(input, () => this.store.dispatch(setAttribute(this.nodeId(), AttributeNames.conditionValue, record.id)));
    this.errors().field(AttributeNames.conditionValue).reset();
    this.focusValue();
  }

  focusValue() {
    focusKeepingListClosed(document.getElementById('scalar-value'));
  }

  get settings() {
    return SCALAR_FILTERS[this.filterType()];
  }

  // The kind of the value says the input: a count, a year or a period is a number whatever the column type, `on` takes a day
  // and so does a date of a column that holds only a day. A time already in the query stays until another day is picked.
  private get input() {
    const kind = valueKindFor(this.operator ?? '', this.attributeType());
    return valueInputFor(kind === 'date' && this.dateOnly ? 'day' : kind);
  }

  get inputType(): string {
    return this.input?.type ?? (FilterStaticData.isIntegerOperator(this.operator ?? '') ? 'text' : this.settings.inputType);
  }

  get placeholder(): string {
    return this.input?.placeholder
      ?? (FilterStaticData.isIntegerOperator(this.operator ?? '') ? 'Enter a whole number' : this.settings.placeholder);
  }

  /** The label of a date input stays above it, as the browser shows its own format inside. */
  get isDateInput(): boolean {
    return this.inputType === 'datetime-local' || this.inputType === 'date';
  }
}
