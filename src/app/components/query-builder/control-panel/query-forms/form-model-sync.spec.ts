import { TestBed, fakeAsync, flush, flushMicrotasks } from '@angular/core/testing';
import { AttributeData } from '../../models/constants/attribute-data';
import { QueryNodeData } from '../../models/constants/query-node-data';
import { QueryNode } from '../../models/query-node';
import { NodeTreeService } from '../../services/node-tree.service';
import { provideQueryBuilderTesting } from '../../services/query-builder-test-providers';
import { AttributeFormComponent } from './attribute-form/attribute-form.component';
import { ValueFormComponent } from './value-form/value-form.component';

describe('Query forms and the attributes of their node', () => {
  let nodeTree: NodeTreeService;
  let entity: QueryNode;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: provideQueryBuilderTesting() });
    nodeTree = TestBed.inject(NodeTreeService);
    entity = nodeTree.getNodeTree().value.root.next!;
  });

  it('value form keeps the input when the first keystroke creates the attribute', fakeAsync(() => {
    const condition = nodeTree.addNode(QueryNodeData.Condition.NodeName, entity);
    const valueNode = nodeTree.addValueNode(condition);
    const fixture = TestBed.createComponent(ValueFormComponent);
    const form = fixture.componentInstance;
    fixture.componentRef.setInput('nodeId', valueNode.id);
    form.ngOnInit();

    form.valueFormControl.setValue('a');

    expect(form.valueFormControl.value).toBe('a');
    expect(valueNode.findAttribute(AttributeData.Value.InnerText.EditorName)!.value$.value).toBe('a');
    fixture.destroy();
    flush();
  }));

  it('attribute form follows attributes added later and keeps typed text', fakeAsync(() => {
    const node = nodeTree.addNode(QueryNodeData.Attribute.NodeName, entity);
    const fixture = TestBed.createComponent(AttributeFormComponent);
    const form = fixture.componentInstance;
    fixture.componentRef.setInput('nodeId', node.id);
    form.ngOnInit();
    const name = form.attributeForm.get('name');
    const alias = form.attributeForm.get('alias');

    alias!.setValue('n');
    name!.setValue('na');
    expect(alias!.value).toBe('n');
    expect(name!.value).toBe('na');

    node.setAttribute(AttributeData.Attribute.Name, 'name');
    flushMicrotasks();
    expect(name!.value).toBe('name');
    node.removeAttribute(AttributeData.Attribute.Alias.EditorName);
    node.setAttribute(AttributeData.Attribute.Alias, 'other');
    flushMicrotasks();
    expect(alias!.value).toBe('other');

    fixture.destroy();
    flush();
  }));
});
