import { ComponentFixture, TestBed, discardPeriodicTasks, fakeAsync, flush, tick } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { Observable, of, throwError } from 'rxjs';
import { SessionStore } from 'src/app/services/session-store';
import { AttributeModel } from 'src/app/models/incoming/attrubute/attribute-model';
import { AttributeData } from '../../../../models/constants/attribute-data';
import { QueryNodeData } from '../../../../models/constants/query-node-data';
import { AttributeEntityService } from '../../../../services/entity-services/attribute-entity.service';
import { EntityEntityService } from '../../../../services/entity-services/entity-entity.service';
import { PicklistEntityService } from '../../../../services/entity-services/picklist-entity.service';
import { NodeTreeService } from '../../../../services/node-tree.service';
import { provideQueryBuilderTesting } from '../../../../services/query-builder-test-providers';
import { ControlPanelComponent } from '../../../control-panel.component';
import { OptionValueFormComponent } from './option-value-form.component';

describe('Option value form: empty and failed lists', () => {
  let fixture: ComponentFixture<ControlPanelComponent>;
  let getOptions: jasmine.Spy;

  const priority: AttributeModel = { logicalName: 'pet_priority', displayName: 'Priority', attributeType: 'Picklist' };

  const environment = { url: 'https://org.crm.dynamics.com', apiUrl: 'https://org.crm.dynamics.com', friendlyName: 'Test', urlName: 'org' };

  function setUp(options: Observable<{ value: number, label: string }[]>, withEnvironment = true): OptionValueFormComponent {
    TestBed.configureTestingModule({
      imports: [ControlPanelComponent],
      providers: [...provideQueryBuilderTesting()]
    });
    if (withEnvironment) {
      TestBed.inject(SessionStore).setEnvironment(environment);
    }
    spyOn(TestBed.inject(EntityEntityService), 'getEntities').and.returnValue(of([
      { logicalName: 'pet_task', displayName: 'Task', entitySetName: 'pet_tasks' }
    ]));
    spyOn(TestBed.inject(AttributeEntityService), 'getAttributes').and.returnValue(of([priority]));
    getOptions = spyOn(TestBed.inject(PicklistEntityService), 'getOptions').and.returnValue(options);

    const nodeTree = TestBed.inject(NodeTreeService);
    const entity = nodeTree.getNodeTree().value.root.next;
    entity.setAttribute(AttributeData.Entity.Name, 'pet_task');
    const filter = nodeTree.addNode(QueryNodeData.Filter.NodeName, entity);
    const condition = nodeTree.addNode(QueryNodeData.Condition.NodeName, filter);
    condition.setAttribute(AttributeData.Condition.Attribute, 'pet_priority');
    fixture = TestBed.createComponent(ControlPanelComponent);
    nodeTree.selectedNode$ = condition;
    fixture.detectChanges();
    tick(100);
    fixture.detectChanges();
    return fixture.debugElement.query(By.directive(OptionValueFormComponent))?.componentInstance;
  }

  function finish(): void {
    fixture.destroy();
    flush();
    discardPeriodicTasks();
  }

  function openedText(): string {
    fixture.debugElement.query(By.css('#picklist-value'))?.nativeElement.click();
    fixture.detectChanges();
    tick(100);
    fixture.detectChanges();
    return document.querySelector('[data-testid="option-value-empty"]')?.textContent.trim() ?? '';
  }

  it('says the choice has no options when it loaded empty', fakeAsync(() => {
    const form = setUp(of([]));

    expect(getOptions).toHaveBeenCalled();
    expect(form.loadFailed$.value).toBeFalse();
    expect(openedText()).toBe('This choice has no options.');
    finish();
  }));

  it('says the options could not be loaded when the load failed', fakeAsync(() => {
    spyOn(console, 'error');
    const form = setUp(throwError(() => new Error('boom')));

    expect(form.loadFailed$.value).toBeTrue();
    expect(openedText()).toBe('Could not load the options. Reload to try again.');
    finish();
  }));

  it('does not flag a list that loaded', fakeAsync(() => {
    const form = setUp(of([{ value: 1, label: 'High' }]));

    expect(form.loadFailed$.value).toBeFalse();
    expect(openedText()).toBe('');
    finish();
  }));

  it('asks to connect when there is no environment', fakeAsync(() => {
    setUp(of([]), false);

    expect(openedText()).toBe('Connect to an environment to load the options.');
    finish();
  }));

  it('asks to connect when the environment is disconnected after a failed load', fakeAsync(() => {
    spyOn(console, 'error');
    const form = setUp(throwError(() => new Error('boom')));
    expect(form.loadFailed$.value).toBeTrue();

    TestBed.inject(SessionStore).setEnvironment(null);
    fixture.detectChanges();
    tick(100);

    expect(openedText()).toBe('Connect to an environment to load the options.');
    finish();
  }));

  it('asks for a valid entity when the parent entity name is emptied', fakeAsync(() => {
    setUp(of([]));
    TestBed.inject(NodeTreeService).getNodeTree().value.root.next.setAttribute(AttributeData.Entity.Name, '');
    fixture.detectChanges();
    tick(100);

    expect(openedText()).toBe('Choose a valid entity to load the options.');
    finish();
  }));

  it('prefers the invalid entity over an earlier failed load', fakeAsync(() => {
    spyOn(console, 'error');
    const form = setUp(throwError(() => new Error('boom')));
    expect(form.loadFailed$.value).toBeTrue();

    TestBed.inject(NodeTreeService).getNodeTree().value.root.next.setAttribute(AttributeData.Entity.Name, 'no_such_entity');
    fixture.detectChanges();
    tick(100);

    expect(openedText()).toBe('Choose a valid entity to load the options.');
    finish();
  }));
});
