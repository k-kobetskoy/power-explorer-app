import type { Mock } from 'vitest';
import { ComponentFixture, TestBed, discardPeriodicTasks, fakeAsync, flush, tick } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { Observable, ReplaySubject, of, throwError } from 'rxjs';
import { SessionStore } from 'src/app/services/session-store';
import { AttributeModel } from 'src/app/models/incoming/attrubute/attribute-model';
import { AttributeData } from '../../../../models/constants/attribute-data';
import { QueryNodeData } from '../../../../models/constants/query-node-data';
import { AttributeEntityService } from '../../../../services/entity-services/attribute-entity.service';
import { EntityEntityService } from '../../../../services/entity-services/entity-entity.service';
import { PicklistEntityService } from '../../../../services/entity-services/picklist-entity.service';
import { provideQueryBuilderTesting } from '../../../../services/query-builder-test-providers';
import { ControlPanelComponent } from '../../../control-panel.component';
import { OptionValueFormComponent } from './option-value-form.component';
import { testQuery } from '../../../../services/query-testing';
import { columnsFromAttributes } from 'src/app/components/query-builder/services/entity-services/columns-testing';

describe('Option value form: empty and failed lists', () => {
  let fixture: ComponentFixture<ControlPanelComponent>;
  let getOptions: Mock;

  const priority: AttributeModel = { logicalName: 'pet_priority', displayName: 'Priority', attributeType: 'Picklist' };

  const environment = { url: 'https://org.crm.dynamics.com', apiUrl: 'https://org.crm.dynamics.com', friendlyName: 'Test', urlName: 'org' };

  function setUp(options: Observable<{ value: number, label: string }[]>, withEnvironment = true, operator?: string, values: string[] = []): OptionValueFormComponent {
    TestBed.configureTestingModule({
      imports: [ControlPanelComponent],
      providers: [...provideQueryBuilderTesting()]
    });
    if (withEnvironment) {
      TestBed.inject(SessionStore).setEnvironment(environment);
    }
    vi.spyOn(TestBed.inject(EntityEntityService), 'getEntities').mockReturnValue(of([
      { logicalName: 'pet_task', displayName: 'Task', entitySetName: 'pet_tasks' }
    ]));
    vi.spyOn(TestBed.inject(AttributeEntityService), 'getAttributes').mockReturnValue(of([priority]));
    vi.spyOn(TestBed.inject(AttributeEntityService), 'getColumns').mockImplementation(columnsFromAttributes(TestBed.inject(AttributeEntityService)));
    getOptions = vi.spyOn(TestBed.inject(PicklistEntityService), 'getOptions').mockReturnValue(options);

    const nodeTree = testQuery();
    const entity = nodeTree.root.next;
    entity!.setAttribute(AttributeData.Entity.Name, 'pet_task');
    const filter = nodeTree.addNode(QueryNodeData.Filter.NodeName, entity);
    const condition = nodeTree.addNode(QueryNodeData.Condition.NodeName, filter);
    condition.setAttribute(AttributeData.Condition.Attribute, 'pet_priority');
    if (operator) {
      condition.setAttribute(AttributeData.Condition.Operator, operator);
      nodeTree.addValueNodes(condition, values);
    }
    fixture = TestBed.createComponent(ControlPanelComponent);
    nodeTree.selectedNode = condition;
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
    expect(form.loadFailed$.value).toBe(false);
    expect(openedText()).toBe('This choice has no options.');
    finish();
  }));

  it('says the options could not be loaded when the load failed', fakeAsync(() => {
    vi.spyOn(console, 'error').mockReturnValue(undefined);
    const form = setUp(throwError(() => new Error('boom')));

    expect(form.loadFailed$.value).toBe(true);
    expect(openedText()).toBe('Could not load the options. Reload to try again.');
    finish();
  }));

  it('does not flag a list that loaded', fakeAsync(() => {
    const form = setUp(of([{ value: 1, label: 'High' }]));

    expect(form.loadFailed$.value).toBe(false);
    expect(openedText()).toBe('');
    finish();
  }));

  it('asks to connect when there is no environment', fakeAsync(() => {
    setUp(of([]), false);

    expect(openedText()).toBe('Connect to an environment to load the options.');
    finish();
  }));

  it('asks to connect when the environment is disconnected after a failed load', fakeAsync(() => {
    vi.spyOn(console, 'error').mockReturnValue(undefined);
    const form = setUp(throwError(() => new Error('boom')));
    expect(form.loadFailed$.value).toBe(true);

    TestBed.inject(SessionStore).setEnvironment(null);
    fixture.detectChanges();
    tick(100);

    expect(openedText()).toBe('Connect to an environment to load the options.');
    finish();
  }));

  it('asks for a valid entity when the parent entity name is emptied', fakeAsync(() => {
    setUp(of([]));
    testQuery().root.next!.setAttribute(AttributeData.Entity.Name, '');
    fixture.detectChanges();
    tick(100);

    expect(openedText()).toBe('Choose a valid entity to load the options.');
    finish();
  }));

  it('prefers the invalid entity over an earlier failed load', fakeAsync(() => {
    vi.spyOn(console, 'error').mockReturnValue(undefined);
    const form = setUp(throwError(() => new Error('boom')));
    expect(form.loadFailed$.value).toBe(true);

    testQuery().root.next!.setAttribute(AttributeData.Entity.Name, 'no_such_entity');
    fixture.detectChanges();
    tick(100);

    expect(openedText()).toBe('Choose a valid entity to load the options.');
    finish();
  }));

  describe('the entity of the column (PER-161)', () => {
    // A link-entity with an invalid name has no columns, so the form of the column is not shown: only this case is reachable
    it('does not blame the entity when the link-entity of entityname is valid, though the parent entity is not', fakeAsync(() => {
      const form = setUp(of([]));
      const nodeTree = testQuery();
      const condition = nodeTree.nodes().find(node => node.id === form.nodeId())!;
      const entity = nodeTree.root.next;
      const link = nodeTree.addNode(QueryNodeData.Link.NodeName, entity);
      link.setAttribute(AttributeData.Link.Entity, 'pet_task');
      link.setAttribute(AttributeData.Link.Alias, 'l');
      condition.setAttribute(AttributeData.Condition.Entity, 'l');
      entity!.setAttribute(AttributeData.Entity.Name, 'no_such_entity');
      nodeTree.selectedNode = condition;
      fixture.detectChanges();
      tick(100);
      fixture.detectChanges();

      expect(openedText()).toBe('This choice has no options.');
      finish();
    }));
  });

  describe('In and Not In', () => {
    const high = [{ value: 1, label: 'High' }, { value: 2, label: 'Low' }];
    const el = () => fixture.nativeElement as HTMLElement;
    const list = () => el().querySelector('app-option-multi-select');
    const codes = () => el().querySelector<HTMLInputElement>('#multi-values');
    const link = (name: string) => Array.from(el().querySelectorAll('button')).find(button => button.textContent.trim() === name);
    const note = () => el().querySelector('app-multi-value-form p.text-xs:not(.text-destructive)')?.textContent.trim();

    function settle(): void {
      fixture.detectChanges();
      tick(100);
      fixture.detectChanges();
    }

    it('picks from the list when the options are loaded, and offers the codes', fakeAsync(() => {
      setUp(of(high), true, 'in', ['1']);

      expect(list()).toBeTruthy();
      expect(codes()).toBeNull();
      expect(link('Enter codes instead')).toBeTruthy();
      finish();
    }));

    it('also picks from the list for Not In', fakeAsync(() => {
      setUp(of(high), true, 'not-in', ['1']);

      expect(list()).toBeTruthy();
      finish();
    }));

    it('types the codes after the link, and goes back with the other link', fakeAsync(() => {
      setUp(of(high), true, 'in', ['1']);

      link('Enter codes instead')!.click();
      settle();
      expect(list()).toBeNull();
      expect(codes()).toBeTruthy();
      expect(note()).toContain('Separate values with commas');
      expect(link('Choose from the list')).toBeTruthy();

      link('Choose from the list')!.click();
      settle();
      expect(list()).toBeTruthy();
      expect(codes()).toBeNull();
      finish();
    }));

    it('does not keep the choice of the codes in the form of the next open', fakeAsync(() => {
      setUp(of(high), true, 'in', ['1']);
      link('Enter codes instead')!.click();
      settle();
      fixture.destroy();

      fixture = TestBed.createComponent(ControlPanelComponent);
      fixture.detectChanges();
      tick(100);
      fixture.detectChanges();

      expect(list()).toBeTruthy();
      finish();
    }));

    it('shows the list with the spinner while the options load', fakeAsync(() => {
      const form = setUp(of([]), true, 'in', ['1']);
      form.isLoading$.next(true);
      settle();

      expect(list()).toBeTruthy();
      expect(el().querySelector('hlm-spinner')).toBeTruthy();
      finish();
    }));

    for (const [name, reason, text] of [
      ['has no options', 'no-options', 'This choice has no options. You can still enter codes.'],
      ['could not load them', 'load-failed', 'Could not load the options. Reload to try again, or enter the codes.']
    ]) {
      it(`types the codes with the reason when the list ${name}`, fakeAsync(() => {
        vi.spyOn(console, 'error').mockReturnValue(undefined);
        setUp(reason === 'load-failed' ? throwError(() => new Error('boom')) : of([]), true, 'in', ['1']);

        expect(list()).toBeNull();
        expect(codes()).toBeTruthy();
        expect(note()).toBe(text);
        expect(link('Choose from the list')).toBeUndefined();
        finish();
      }));
    }

    it('types the codes with the reason when there is no environment', fakeAsync(() => {
      setUp(of([]), false, 'in');

      expect(codes()).toBeTruthy();
      expect(note()).toBe('Connect to an environment to choose from the options, or enter the codes.');
      finish();
    }));

    it('types the codes with the reason when the entity is not valid', fakeAsync(() => {
      setUp(of(high), true, 'in');
      testQuery().root.next!.setAttribute(AttributeData.Entity.Name, '');
      settle();

      expect(codes()).toBeTruthy();
      expect(note()).toBe('Choose a valid entity to see the options, or enter the codes.');
      finish();
    }));

    it('keeps the reason next to an error', fakeAsync(() => {
      setUp(of([]), true, 'in');
      codes()!.focus();
      codes()!.blur();
      settle();

      expect(note()).toBe('This choice has no options. You can still enter codes.');
      expect(el().querySelector('app-multi-value-form app-field-error p')).toBeTruthy();
      finish();
    }));

    it('keeps the field of the codes while it has the focus when the options arrive, and goes back to the list after', fakeAsync(() => {
      const options = new ReplaySubject<{ value: number, label: string }[]>(1);
      options.next([]);
      setUp(options, true, 'in');
      document.body.appendChild(fixture.nativeElement);
      codes()!.focus();

      options.next(high);
      settle();
      expect(codes()).toBeTruthy();

      codes()!.blur();
      codes()!.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
      settle();
      expect(list()).toBeTruthy();
      finish();
    }));

    it('keeps the fields of the codes for an operator with two values', fakeAsync(() => {
      setUp(of(high), true, 'between', ['1', '2']);

      expect(list()).toBeNull();
      expect(el().querySelector('#multi-value-first')).toBeTruthy();
      expect(el().querySelector('#multi-value-second')).toBeTruthy();
      expect(codes()).toBeNull();
      finish();
    }));
  });
});
