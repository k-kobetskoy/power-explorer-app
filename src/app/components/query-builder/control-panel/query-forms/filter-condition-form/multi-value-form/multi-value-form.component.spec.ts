import { TestBed, fakeAsync, flush } from '@angular/core/testing';
import { MultiValueFormComponent } from './multi-value-form.component';
import { MultiValueNodesService } from '../../../../services/multi-value-nodes.service';
import { NodeTreeService } from '../../../../services/node-tree.service';
import { QueryNodeData } from '../../../../models/constants/query-node-data';
import { provideQueryBuilderTesting } from '../../../../services/query-builder-test-providers';
import { FormErrorsFactory } from '../../shared/form-errors';
import { DestroyRef } from '@angular/core';
import { VALUES_FIELD } from '../../../../models/node-errors';

describe('MultiValueFormComponent', () => {
  function setup() {
    TestBed.configureTestingModule({ imports: [MultiValueFormComponent], providers: provideQueryBuilderTesting() });
    const tree = TestBed.inject(NodeTreeService);
    const entity = tree.getNodeTree().value.root.next;
    const condition = tree.addNode(QueryNodeData.Filter.NodeName, entity).next;
    const fixture = TestBed.createComponent(MultiValueFormComponent);
    fixture.componentRef.setInput('selectedNode', condition);
    fixture.componentRef.setInput('errors', TestBed.inject(FormErrorsFactory).create(condition, { [VALUES_FIELD]: 'afterLeave' }, TestBed.inject(DestroyRef)));
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    return { fixture, el, condition, service: TestBed.inject(MultiValueNodesService) };
  }

  it('clear button discards typed values instead of committing them', fakeAsync(() => {
    const { fixture, el, condition, service } = setup();
    const input = el.querySelector('input') as HTMLInputElement;
    input.focus();
    input.value = 'a, b';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    const button = el.querySelector('button') as HTMLButtonElement;
    // A real mousedown moves focus (and so fires blur) unless it is default-prevented
    const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    button.dispatchEvent(down);
    expect(down.defaultPrevented).toBeTrue();
    button.click();
    fixture.detectChanges();

    expect(service.getValueNodes(condition).length).toBe(0);
    expect(input.value).toBe('');
    flush();
  }));

  it('still commits typed values on blur', fakeAsync(() => {
    const { fixture, el, condition, service } = setup();
    const input = el.querySelector('input') as HTMLInputElement;
    input.value = 'a, b';
    input.dispatchEvent(new Event('input'));
    input.dispatchEvent(new Event('blur'));
    fixture.detectChanges();

    expect(service.getValueNodes(condition).length).toBe(2);
    flush();
  }));
});
