import type { Mock } from 'vitest';
import { ComponentFixture, TestBed, discardPeriodicTasks, fakeAsync, flush, tick } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { Observable, Subject, of, throwError } from 'rxjs';
import { HlmDialogService } from '@spartan-ng/helm/dialog';
import { By } from '@angular/platform-browser';
import { AttributeModel } from 'src/app/models/incoming/attrubute/attribute-model';
import { SessionStore } from 'src/app/services/session-store';
import { AttributeData } from '../../../../models/constants/attribute-data';
import { QueryNodeData } from '../../../../models/constants/query-node-data';
import { AttributeEntityService } from '../../../../services/entity-services/attribute-entity.service';
import { columnsFromAttributes } from '../../../../services/entity-services/columns-testing';
import { EntityEntityService } from '../../../../services/entity-services/entity-entity.service';
import { RecordPage, RecordService } from '../../../../services/entity-services/record.service';
import { EditorTextService } from '../../../../services/editor-text.service';
import { provideQueryBuilderTesting } from '../../../../services/query-builder-test-providers';
import { queryText } from '../../../../services/query-model-testing';
import { TestNode, TestQuery, testQuery } from '../../../../services/query-testing';
import { UnparsedEditsService } from '../../../../services/unparsed-edits.service';
import { FakeDialogService, registerFakeEditor } from '../../../../services/unparsed-edits-testing';
import { ControlPanelComponent } from '../../../control-panel.component';
import { RecordPickerComponent } from './record-picker.component';
import { SEARCH_DELAY } from './record-search.component';

// PER-354: the record of a lookup condition is picked by its name
describe('Record search of a condition', () => {
  const DANA = '8c1d2e4f-0000-0000-0000-000000000001';
  const ALEX = '8c1d2e4f-0000-0000-0000-000000000002';

  let fixture: ComponentFixture<ControlPanelComponent>;
  let nodeTree: TestQuery;
  let condition: TestNode;
  let search: Mock;
  let dialog: FakeDialogService;

  const column = (logicalName: string, attributeType: string): AttributeModel => ({ logicalName, displayName: '', attributeType });
  const pageOf = (...records: [string, string][]): RecordPage => ({ records: records.map(([id, name]) => ({ id, name })), more: false });

  interface Setup {
    attribute?: AttributeModel;
    targets?: string[];
    operator?: string;
    attributes?: Record<string, string>;
    answer?: () => Observable<RecordPage>;
  }

  function setUp({ attribute = column('ownerid', 'Owner'), targets = ['contact'], operator = 'eq', attributes = {}, answer }: Setup = {}): void {
    dialog = new FakeDialogService();
    TestBed.configureTestingModule({
      imports: [ControlPanelComponent],
      providers: [...provideQueryBuilderTesting(), { provide: HlmDialogService, useValue: dialog }]
    });
    TestBed.inject(SessionStore).setEnvironment({ url: 'https://example.test', apiUrl: 'https://example.test', friendlyName: 'Test', urlName: 'test' });
    vi.spyOn(TestBed.inject(EntityEntityService), 'getEntities').mockReturnValue(of([
      { logicalName: 'pet_task', displayName: 'Task', entitySetName: 'pet_tasks', primaryIdAttribute: 'pet_taskid' },
      { logicalName: 'contact', displayName: 'Contact', entitySetName: 'contacts', primaryIdAttribute: 'contactid', primaryNameAttribute: 'fullname' },
      { logicalName: 'account', displayName: 'Account', entitySetName: 'accounts', primaryIdAttribute: 'accountid', primaryNameAttribute: 'name' }
    ]));
    const attributeService = TestBed.inject(AttributeEntityService);
    vi.spyOn(attributeService, 'getAttributes').mockReturnValue(of([attribute]));
    vi.spyOn(attributeService, 'getColumns').mockImplementation(columnsFromAttributes(attributeService));
    vi.spyOn(attributeService, 'getLookupTargets').mockReturnValue(of({ [attribute.logicalName]: targets }));
    const records = TestBed.inject(RecordService);
    search = vi.spyOn(records, 'search').mockImplementation(answer ?? (() => of(pageOf([DANA, 'Dana'], [ALEX, 'Alex']))));
    vi.spyOn(records, 'namesOf').mockReturnValue(of(new Map()));

    nodeTree = testQuery();
    const entity = nodeTree.root.next;
    entity!.setAttribute(AttributeData.Entity.Name, 'pet_task');
    const filter = nodeTree.addNode(QueryNodeData.Filter.NodeName, entity);
    condition = nodeTree.addNode(QueryNodeData.Condition.NodeName, filter);
    condition.setAttribute(AttributeData.Condition.Attribute, attribute.logicalName);
    condition.setAttribute(AttributeData.Condition.Operator, operator);
    Object.entries(attributes).forEach(([name, value]) => condition.setAttribute(name, value));
    fixture = TestBed.createComponent(ControlPanelComponent);
    document.body.appendChild(fixture.nativeElement);
    nodeTree.selectedNode = condition;
    settle();
  }

  function settle(time = 100): void {
    fixture.detectChanges();
    tick(time);
    fixture.detectChanges();
  }

  function finish(): void {
    fixture.destroy();
    fixture.nativeElement.remove();
    flush();
    discardPeriodicTasks();
  }

  const searchButton = () => fixture.nativeElement.querySelector('button[aria-label="Search records"]') as HTMLButtonElement | null;
  const popover = () => document.querySelector<HTMLElement>('[data-record-picker]');
  const searchInput = () => popover()!.querySelector<HTMLInputElement>('input[role="combobox"]')!;
  const rows = () => Array.from(popover()!.querySelectorAll<HTMLElement>('[role="option"]'));
  const rowNames = () => rows().map(row => row.querySelector('[title]')!.textContent!.trim());

  function open(): void {
    searchButton()!.click();
    settle();
  }

  const tableButtons = () => Array.from(popover()!.querySelectorAll<HTMLButtonElement>('hlm-toggle-group button'));

  function chooseAccount(): void {
    tableButtons().find(button => button.textContent!.trim() === 'Account')!.click();
    settle(SEARCH_DELAY);
  }

  const field = (selector: string) => fixture.nativeElement.querySelector(selector) as HTMLInputElement;
  const error = (name = 'value') => fixture.nativeElement.querySelector(`#error-${name}`)?.textContent?.trim() ?? '';

  // The close of the popover does not finish in fakeAsync, so its report is sent by hand
  function reportClosed(): void {
    (fixture.debugElement.query(By.directive(RecordPickerComponent)).componentInstance as RecordPickerComponent).closed.emit();
    settle();
  }

  /** Focuses an element outside the form, as a click into the XML editor does. */
  function focusElsewhere(): void {
    const elsewhere = fixture.nativeElement.appendChild(document.createElement('button')) as HTMLButtonElement;
    elsewhere.focus();
  }

  function type(text: string): void {
    searchInput().value = text;
    searchInput().dispatchEvent(new Event('input'));
    settle(SEARCH_DELAY);
  }

  it('is offered for the primary key of the table and for no other id column', fakeAsync(() => {
    setUp({ attribute: column('pet_taskid', 'Uniqueidentifier') });
    expect(searchButton()).not.toBeNull();
    finish();
    TestBed.resetTestingModule();

    setUp({ attribute: column('pet_externalid', 'Uniqueidentifier') });
    expect(searchButton()).toBeNull();
    finish();
  }));

  it('writes the id of the picked record', fakeAsync(() => {
    setUp();
    open();

    rows()[1].click();
    settle();

    expect(queryText()).toContain(`value="${ALEX}"`);
    finish();
  }));

  it('asks about unparsed edits before it writes the picked record', fakeAsync(() => {
    setUp();
    const editorText = TestBed.inject(EditorTextService);
    editorText.giveTreeText(queryText());
    registerFakeEditor(TestBed.inject(UnparsedEditsService), editorText);
    editorText.publish(queryText());
    open();
    editorText.publish('<fetch top="99" />');

    rows()[0].click();
    settle();

    expect(dialog.questions.length).toBe(1);
    expect(queryText()).not.toContain(DANA);
    finish();
  }));

  it('shows the rows of the last text only, whatever answers first', fakeAsync(() => {
    const answers = new Map<string, Subject<RecordPage>>();
    setUp();
    search.mockImplementation((_, { term }) => {
      answers.set(term, new Subject<RecordPage>());
      return answers.get(term)!;
    });
    open();

    type('a');
    type('al');
    answers.get('al')!.next(pageOf([ALEX, 'Alex']));
    answers.get('a')!.next(pageOf([DANA, 'Dana']));
    settle();

    expect(rowNames()).toEqual(['Alex']);
    finish();
  }));

  it('picks the first row of the text when Enter comes before the rows', fakeAsync(() => {
    const answer = new Subject<RecordPage>();
    setUp();
    search.mockImplementation((_, { term }) => term ? answer : of(pageOf([DANA, 'Dana'])));
    open();

    searchInput().value = 'al';
    searchInput().dispatchEvent(new Event('input'));
    searchInput().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    settle(SEARCH_DELAY);
    expect(queryText()).not.toContain('value=');
    answer.next(pageOf([ALEX, 'Alex']));
    settle();

    expect(queryText()).toContain(`value="${ALEX}"`);
    finish();
  }));

  it('starts with the table of the `uitype` when the column has several', fakeAsync(() => {
    setUp({ targets: ['contact', 'account'], attributes: { value: DANA, uitype: 'account' } });
    open();

    expect(search.mock.lastCall![0].logicalName).toBe('account');
    finish();
  }));

  it('keeps the order of two tables, starts with the first and searches the one that is chosen', fakeAsync(() => {
    setUp({ targets: ['contact', 'account'] });
    open();
    expect(tableButtons().map(button => button.textContent!.trim())).toEqual(['Contact', 'Account']);
    expect(search.mock.lastCall![0].logicalName).toBe('contact');

    chooseAccount();

    expect(search.mock.lastCall![0].logicalName).toBe('account');
    finish();
  }));

  it('starts with the first table by label when there are more than two', fakeAsync(() => {
    setUp({ targets: ['pet_task', 'contact', 'account'] });
    open();

    expect(search.mock.lastCall![0].logicalName).toBe('account');
    finish();
  }));

  it('says that the tables are not there, without a spinner or a retry', fakeAsync(() => {
    setUp({ targets: ['pet_gone'] });
    searchButton()!.click();
    settle();

    expect(popover()!.textContent).toContain('The tables of this column are not available.');
    expect(popover()!.querySelector('hlm-spinner')).toBeNull();
    expect(popover()!.textContent).not.toContain('Try again');
    finish();
  }));

  it('opens on the table chosen last for the column', fakeAsync(() => {
    setUp({ targets: ['contact', 'account'] });
    open();
    chooseAccount();
    // The form is drawn anew, so nothing but the service remembers the choice
    nodeTree.selectedNode = condition.parent!;
    settle();
    nodeTree.selectedNode = condition;
    settle();

    search.mockClear();
    open();

    expect(search.mock.lastCall![0].logicalName).toBe('account');
    finish();
  }));

  it('says that the records are closed to the user', fakeAsync(() => {
    setUp({ answer: () => throwError(() => new HttpErrorResponse({ status: 403 })) });
    open();

    expect(popover()!.textContent).toContain('You do not have access to the records of Contact. A GUID can still be pasted.');
    finish();
  }));

  it('shows the format error when the focus is elsewhere after the search closed', fakeAsync(() => {
    setUp();
    const value = field('#scalar-value');
    value.value = 'abc';
    value.dispatchEvent(new Event('input'));
    settle();

    value.focus();
    reportClosed();
    expect(error()).toBe('');

    focusElsewhere();
    reportClosed();
    expect(error()).toContain('not a valid GUID');
    finish();
  }));

  it('shows the error of the values when the focus is outside their group after the search closed', fakeAsync(() => {
    setUp({ operator: 'in' });
    open();
    rows()[0].click();
    settle();
    condition.children[0].setAttribute(AttributeData.Value.InnerText, 'abc');
    settle();

    field('#multi-values').focus();
    reportClosed();
    expect(error('values')).toBe('');

    focusElsewhere();
    reportClosed();
    expect(error('values')).toContain('not a valid GUID');
    finish();
  }));

  it('keeps the typed list and shows no error while the focus is in the search', fakeAsync(() => {
    setUp({ operator: 'in' });
    field('#multi-values').focus();

    open();
    searchInput().focus();
    settle();

    expect(error('values')).toBe('');
    expect(popover()).not.toBeNull();
    finish();
  }));

  it('adds and removes values as rows are picked, and stays open', fakeAsync(() => {
    setUp({ operator: 'in' });
    open();

    rows()[0].click();
    settle();
    rows()[1].click();
    settle();
    expect(condition.children.map(child => child.value('valuenodeinnertext'))).toEqual([DANA, ALEX]);

    rows()[0].click();
    settle();
    expect(condition.children.map(child => child.value('valuenodeinnertext'))).toEqual([ALEX]);
    expect(popover()).not.toBeNull();
    finish();
  }));
});
