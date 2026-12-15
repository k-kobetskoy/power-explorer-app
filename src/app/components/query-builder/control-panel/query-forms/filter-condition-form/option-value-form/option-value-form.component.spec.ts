import { ComponentFixture, TestBed, discardPeriodicTasks, fakeAsync, flush, tick } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { Observable, of, throwError } from 'rxjs';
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

  function setUp(options: Observable<{ value: number, label: string }[]>): OptionValueFormComponent {
    TestBed.configureTestingModule({
      imports: [ControlPanelComponent],
      providers: [...provideQueryBuilderTesting()]
    });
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
});
