import { ComponentFixture, TestBed, discardPeriodicTasks, fakeAsync, flush, tick } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { NEVER, Observable, of, throwError } from 'rxjs';
import { AttributeModel } from 'src/app/models/incoming/attrubute/attribute-model';
import { AttributeData } from '../../../models/constants/attribute-data';
import { QueryNodeData } from '../../../models/constants/query-node-data';
import { AttributeEntityService } from '../../../services/entity-services/attribute-entity.service';
import { EntityEntityService } from '../../../services/entity-services/entity-entity.service';
import { PicklistEntityService } from '../../../services/entity-services/picklist-entity.service';
import { provideQueryBuilderTesting } from '../../../services/query-builder-test-providers';
import { ControlPanelComponent } from '../../control-panel.component';
import { OperatorValueBaseFormComponent } from '../operator-value-base-form.component';
import { OptionValueFormComponent } from './option-value-form/option-value-form.component';
import { ScalarValueFormComponent } from './scalar-value-form/scalar-value-form.component';
import { StringFormComponent } from './string-form/string-form.component';
import { TestNode, testQuery } from '../../../services/query-testing';
import { columnsFromAttributes } from 'src/app/components/query-builder/services/entity-services/columns-testing';

/** PER-173: a condition compares its column with a typed value or with another column (`valueof`), never with both. */
describe('Condition Column mode (PER-173)', () => {
  let fixture: ComponentFixture<ControlPanelComponent>;
  let condition: TestNode;

  const text: AttributeModel = { logicalName: 'name', displayName: 'Name', attributeType: 'String' };
  const count: AttributeModel = { logicalName: 'numberofemployees', displayName: 'Employees', attributeType: 'Integer' };
  const picklist: AttributeModel = { logicalName: 'statecode', displayName: 'Status', attributeType: 'Picklist' };

  /** `contactColumns`: the answer for the columns of a link-entity `pc` to contact, which the query then has. */
  function setUp(attribute: AttributeModel, operator: string, attributes: { value?: string; columnName?: string } = {}, contactColumns?: Observable<AttributeModel[]>): void {
    TestBed.configureTestingModule({
      imports: [ControlPanelComponent],
      providers: [...provideQueryBuilderTesting()]
    });
    vi.spyOn(TestBed.inject(EntityEntityService), 'getEntities').mockReturnValue(of([
      { logicalName: 'pet_task', displayName: 'Task', entitySetName: 'pet_tasks' },
      { logicalName: 'contact', displayName: 'Contact', entitySetName: 'contacts' }
    ]));
    vi.spyOn(TestBed.inject(AttributeEntityService), 'getAttributes').mockImplementation(entityName =>
      entityName === 'contact' && contactColumns ? contactColumns : of([attribute]));
    vi.spyOn(TestBed.inject(AttributeEntityService), 'getColumns').mockImplementation(columnsFromAttributes(TestBed.inject(AttributeEntityService)));
    vi.spyOn(TestBed.inject(PicklistEntityService), 'getOptions').mockReturnValue(of([{ value: 0, label: 'Active' }]));

    const nodeTree = testQuery();
    const entity = nodeTree.root.next;
    entity!.setAttribute(AttributeData.Entity.Name, 'pet_task');
    if (contactColumns) {
      const link = nodeTree.addNode(QueryNodeData.Link.NodeName, entity);
      link.setAttribute(AttributeData.Link.Entity, 'contact');
      link.setAttribute(AttributeData.Link.Alias, 'pc');
    }
    const filter = nodeTree.addNode(QueryNodeData.Filter.NodeName, entity);
    condition = nodeTree.addNode(QueryNodeData.Condition.NodeName, filter);
    condition.setAttribute(AttributeData.Condition.Attribute, attribute.logicalName);
    condition.setAttribute(AttributeData.Condition.Operator, operator);
    if (attributes.value !== undefined) condition.setAttribute(AttributeData.Condition.Value, attributes.value);
    if (attributes.columnName !== undefined) condition.setAttribute(AttributeData.Condition.ValueOf, attributes.columnName);
    fixture = TestBed.createComponent(ControlPanelComponent);
    nodeTree.selectedNode = condition;
    settle();
  }

  function settle(): void {
    fixture.detectChanges();
    tick(100);
    fixture.detectChanges();
  }

  function finish(): void {
    fixture.destroy();
    flush();
    discardPeriodicTasks();
  }

  function form(): OperatorValueBaseFormComponent {
    return (fixture.debugElement.query(By.directive(StringFormComponent))
      ?? fixture.debugElement.query(By.directive(ScalarValueFormComponent))
      ?? fixture.debugElement.query(By.directive(OptionValueFormComponent))).componentInstance;
  }

  const attribute = (name: string): string | undefined => condition.value(name);
  const hasToggle = (): boolean => !!fixture.nativeElement.querySelector('app-compare-mode-toggle hlm-toggle-group');
  const columnField = (): HTMLInputElement | null => fixture.nativeElement.querySelector('#condition-valueof');

  function chooseOperator(operator: string): void {
    form().operatorFormControl.setValue(operator);
    settle();
  }

  function chooseMode(mode: 'value' | 'column'): void {
    form().compareControl.setValue(mode);
    settle();
  }

  function type(input: HTMLInputElement, value: string): void {
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    settle();
  }

  function typeAndLeave(input: HTMLInputElement, value: string): void {
    type(input, value);
    input.dispatchEvent(new Event('change', { bubbles: true }));
    settle();
  }

  for (const [kind, column, valueId] of [['string', text, '#string-value'], ['number', count, '#scalar-value'], ['picklist', picklist, '#picklist-value']] as const) {
    describe(`on a ${kind} column`, () => {
      it('offers the switch for Equal and starts in the Value mode', fakeAsync(() => {
        setUp(column, 'eq', { value: '' });

        expect(hasToggle()).toBe(true);
        expect(columnField()).toBeNull();
        expect(fixture.nativeElement.querySelector(valueId)).not.toBeNull();
        finish();
      }));

      it('writes only valueof in the Column mode and only value in the Value mode', fakeAsync(() => {
        setUp(column, 'eq', { value: 'x' });

        chooseMode('column');
        expect(attribute('valueof')).toBe('');
        expect(condition.value('value')).toBeUndefined();
        expect(columnField()).not.toBeNull();
        expect(fixture.nativeElement.querySelector(valueId)).toBeNull();

        typeAndLeave(columnField()!, 'accountnumber');
        expect(attribute('valueof')).toBe('accountnumber');
        expect(condition.value('value')).toBeUndefined();

        chooseMode('value');
        expect(condition.value('valueof')).toBeUndefined();
        expect(attribute('value')).toBe('');
        expect(columnField()).toBeNull();
        finish();
      }));

      it('opens a condition with valueof in the Column mode and shows the column', fakeAsync(() => {
        setUp(column, 'eq', { columnName: 'pc.fullname' });

        expect(form().compareControl.value).toBe('column');
        expect(columnField()!.value).toBe('pc.fullname');
        expect(fixture.nativeElement.querySelector(valueId)).toBeNull();
        finish();
      }));

      it('drops valueof and goes back to the Value mode when the user chooses an operator that cannot compare columns', fakeAsync(() => {
        setUp(column, 'eq', { columnName: 'accountnumber' });

        chooseOperator('null');
        expect(condition.value('valueof')).toBeUndefined();
        expect(condition.value('value')).toBeUndefined();
        expect(columnField()).toBeNull();

        chooseOperator('eq');
        expect(attribute('value')).toBe('');
        expect(condition.value('valueof')).toBeUndefined();
        expect(columnField()).toBeNull();
        finish();
      }));

      it('keeps valueof when the user chooses another operator that compares columns', fakeAsync(() => {
        setUp(column, 'eq', { columnName: 'accountnumber' });

        chooseOperator('ne');

        expect(attribute('valueof')).toBe('accountnumber');
        expect(condition.value('value')).toBeUndefined();
        expect(columnField()).not.toBeNull();
        finish();
      }));
    });
  }

  it('has no switch for an operator that cannot compare columns, nor for one without a value', fakeAsync(() => {
    setUp(text, 'like', { value: 'a%' });
    expect(hasToggle()).toBe(false);

    chooseOperator('null');
    expect(hasToggle()).toBe(false);

    chooseOperator('in');
    expect(hasToggle()).toBe(false);
    finish();
  }));

  it('shows the column of a condition from the XML whose operator cannot compare columns, without a switch', fakeAsync(() => {
    setUp(text, 'like', { columnName: 'pc.fullname' });

    expect(hasToggle()).toBe(false);
    expect(columnField()!.value).toBe('pc.fullname');
    expect(fixture.nativeElement.querySelector('#string-value')).toBeNull();
    // Nothing is deleted silently: the validator marks it
    expect(attribute('valueof')).toBe('pc.fullname');
    finish();
  }));

  it('leaves the Column mode with the clear button of a column that the operator does not take, and gives the focus to the value', fakeAsync(() => {
    setUp(text, 'like', { columnName: 'pc.fullname' });
    document.body.appendChild(fixture.nativeElement);

    (fixture.nativeElement.querySelector('button[aria-label="Clear column"]') as HTMLButtonElement).click();
    settle();

    expect(condition.value('valueof')).toBeUndefined();
    expect(attribute('value')).toBe('');
    expect(fixture.nativeElement.querySelector('#string-value')).not.toBeNull();
    expect(document.activeElement).toBe(fixture.nativeElement.querySelector('#string-value'));
    fixture.nativeElement.remove();
    finish();
  }));

  it('writes typed text to the node only on change or Enter, and a column picked from the list at once', fakeAsync(() => {
    setUp(text, 'eq', { columnName: '' });

    type(columnField()!, 'accountnum');
    expect(attribute('valueof')).toBe('');

    columnField()!.dispatchEvent(new Event('change', { bubbles: true }));
    expect(attribute('valueof')).toBe('accountnum');

    type(columnField()!, 'accountnumber');
    columnField()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(attribute('valueof')).toBe('accountnumber');

    // Clearing the text is not half a name
    type(columnField()!, '');
    expect(attribute('valueof')).toBe('');
    finish();
  }));

  it('clears only the text with the clear button when the operator takes a column', fakeAsync(() => {
    setUp(text, 'eq', { columnName: 'accountnumber' });

    (fixture.nativeElement.querySelector('button[aria-label="Clear column"]') as HTMLButtonElement).click();
    settle();

    expect(attribute('valueof')).toBe('');
    expect(columnField()).not.toBeNull();
    finish();
  }));

  describe('the group of a link-entity in the list', () => {
    const open = (): void => {
      columnField()!.click();
      settle();
    };
    const notes = (): string[] => Array.from(document.querySelectorAll('[data-testid="valueof-group-note"]')).map(note => note.textContent.trim());
    // The list hides a group that has no option, with its note
    const hidden = (): number => document.querySelectorAll('[data-testid="valueof-group-note"]:is([data-hidden] *)').length;
    const headings = (): string[] => Array.from(document.querySelectorAll('[data-slot="autocomplete-label"]')).map(label => label.textContent.trim());

    it('shows its heading and a spinner with the note while its columns are on the way', fakeAsync(() => {
      setUp(text, 'eq', { columnName: '' }, NEVER);
      open();

      expect(headings()).toContain('pc · contact');
      expect(hidden()).toBe(0);
      expect(notes()).toContain('Loading the columns of contact…');
      expect(document.querySelector('[data-testid="valueof-group-note"] hlm-spinner')).not.toBeNull();
      document.body.click();
      finish();
    }));

    it('shows its heading and a note when its columns do not load', fakeAsync(() => {
      setUp(text, 'eq', { columnName: '' }, throwError(() => new Error('offline')));
      open();

      expect(headings()).toContain('pc · contact');
      expect(hidden()).toBe(0);
      expect(notes()).toContain('Could not load the columns of contact.');
      document.body.click();
      finish();
    }));
  });
});
