import { ComponentFixture, TestBed, discardPeriodicTasks, fakeAsync, flush, flushMicrotasks, tick } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { of } from 'rxjs';
import { HlmDialogService } from '@spartan-ng/helm/dialog';
import { AttributeModel } from 'src/app/models/incoming/attrubute/attribute-model';
import { AttributeData } from '../../models/constants/attribute-data';
import { QueryNodeData } from '../../models/constants/query-node-data';
import { QueryNode } from '../../models/query-node';
import { AttributeEntityService } from '../../services/entity-services/attribute-entity.service';
import { EntityEntityService } from '../../services/entity-services/entity-entity.service';
import { LinkEntityService } from '../../services/entity-services/link-entity.service';
import { EditorTextService } from '../../services/editor-text.service';
import { NodeTreeService } from '../../services/node-tree.service';
import { provideQueryBuilderTesting } from '../../services/query-builder-test-providers';
import { renderFetchXml } from '../../services/query-render.service';
import { UnparsedEditsService } from '../../services/unparsed-edits.service';
import { FakeDialogService, registerFakeEditor } from '../../services/unparsed-edits-testing';
import { ControlPanelComponent } from '../control-panel.component';
import { LinkEntityFormComponent } from './link-entity-form/link-entity-form.component';
import { StringFormComponent } from './filter-condition-form/string-form/string-form.component';

// PER-121: with edits in the XML editor that the tree does not have, nothing in a form may change the tree before the user answers
describe('Query forms with unparsed edits in the XML editor', () => {
  let fixture: ComponentFixture<ControlPanelComponent>;
  let nodeTree: NodeTreeService;
  let editorText: EditorTextService;
  let dialog: FakeDialogService;
  let entity: QueryNode;
  let editor: ReturnType<typeof registerFakeEditor>['editor'];

  const column = (logicalName: string): AttributeModel => ({ logicalName, displayName: '', attributeType: 'String' });

  beforeEach(() => {
    dialog = new FakeDialogService();
    TestBed.configureTestingModule({
      imports: [ControlPanelComponent],
      providers: [...provideQueryBuilderTesting(), { provide: HlmDialogService, useValue: dialog }]
    });
    vi.spyOn(TestBed.inject(EntityEntityService), 'getEntities').mockReturnValue(of([
      { logicalName: 'account', displayName: 'Account', entitySetName: 'accounts' },
      { logicalName: 'contact', displayName: 'Contact', entitySetName: 'contacts' }
    ]));
    const attributeService = TestBed.inject(AttributeEntityService);
    vi.spyOn(attributeService, 'getAttributes').mockReturnValue(of([column('name'), column('city')]));
    vi.spyOn(attributeService, 'getJoinAttributes').mockReturnValue(of([column('name'), column('city')]));
    vi.spyOn(TestBed.inject(LinkEntityService), 'getLinkEntities').mockReturnValue(of({ OneToManyRelationships: [], ManyToOneRelationships: [] }));

    nodeTree = TestBed.inject(NodeTreeService);
    editorText = TestBed.inject(EditorTextService);
    entity = nodeTree.getNodeTree().value.root.next!;
    entity.setAttribute(AttributeData.Entity.Name, 'account');
    fixture = TestBed.createComponent(ControlPanelComponent);
  });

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

  function select(node: QueryNode): void {
    nodeTree.selectedNode$ = node;
    settle();
  }

  /** The editor holds text that is not the tree. Called after the form is shown: the form starts from the tree. */
  function editInEditor(): void {
    nodeTree.xmlRequest$.next(renderFetchXml(nodeTree.getNodeTree().value.root));
    editor = registerFakeEditor(TestBed.inject(UnparsedEditsService), editorText, nodeTree).editor;
    editorText.publish(nodeTree.xmlRequest$.value);
    editorText.publish('<fetch top="99" />');
  }

  const input = (id: string) => fixture.nativeElement.querySelector('#' + id) as HTMLInputElement;
  const value = (node: QueryNode, name: string) => node.findAttribute(name)?.value$.value;
  const xml = () => renderFetchXml(nodeTree.getNodeTree().value.root);

  function type(id: string, text: string): void {
    const element = input(id);
    element.value = text;
    element.dispatchEvent(new Event('input'));
    settle();
  }

  function click(selector: string): void {
    (fixture.nativeElement.querySelector(selector) as HTMLElement).click();
    settle();
  }

  /** What the question does for a change in a form: the tree and the field stay, then Discard applies the change once. */
  function expectAskedBeforeChange(attributeName: string, node: QueryNode, id: string, typed: string): void {
    const treeBefore = xml();
    const before = value(node, attributeName);
    const shownBefore = input(id).value;

    type(id, typed);

    expect(dialog.questions).toEqual([{ reason: 'change' }]);
    expect(xml()).toBe(treeBefore);
    expect(value(node, attributeName)).toBe(before);
    expect(input(id).value).toBe(shownBefore);
    expect(editorText.text).toBe('<fetch top="99" />');

    dialog.answer('discard');
    flushMicrotasks();
    settle();

    expect(editor.showTree).toHaveBeenCalledTimes(1);
    expect(String(value(node, attributeName))).toBe(typed);
    expect(input(id).value).toBe(typed);
  }

  it('root form: a typed value is not written to the fetch node before the answer', fakeAsync(() => {
    select(nodeTree.getNodeTree().value.root);
    editInEditor();

    expectAskedBeforeChange('top', nodeTree.getNodeTree().value.root, 'root-top', '25');
    finish();
  }));

  it('entity form: the first character is asked about, and the entity stays', fakeAsync(() => {
    select(entity);
    editInEditor();

    const treeBefore = xml();
    type('entity-name', 'accountx');

    expect(dialog.questions.length).toBe(1);
    expect(xml()).toBe(treeBefore);
    expect(input('entity-name').value).toBe('account');

    dialog.answer('cancel');
    flushMicrotasks();
    settle();

    expect(value(entity, 'name')).toBe('account');
    expect(input('entity-name').value).toBe('account');
    expect(editorText.text).toBe('<fetch top="99" />');
    finish();
  }));

  it('attribute form: the alias is not written before the answer', fakeAsync(() => {
    const attribute = nodeTree.addNode(QueryNodeData.Attribute.NodeName, entity);
    select(attribute);
    editInEditor();

    expectAskedBeforeChange('alias', attribute, 'attribute-alias', 'x');
    finish();
  }));

  it('filter form: a checkbox does not change the filter before the answer', fakeAsync(() => {
    const filter = nodeTree.addNode(QueryNodeData.Filter.NodeName, entity);
    select(filter);
    editInEditor();
    const treeBefore = xml();

    click('#is-quick-find-fields-checkbox');

    expect(dialog.questions).toEqual([{ reason: 'change' }]);
    expect(xml()).toBe(treeBefore);

    dialog.answer('discard');
    flushMicrotasks();
    settle();
    tick(100);

    expect(value(filter, 'isquickfindfields')).toBe('true');
    finish();
  }));

  it('condition form: a typed column is not written before the answer', fakeAsync(() => {
    const condition = nodeTree.addNode(QueryNodeData.Condition.NodeName, entity);
    select(condition);
    editInEditor();
    const treeBefore = xml();

    type('condition-attribute', 'na');

    expect(dialog.questions.length).toBe(1);
    expect(xml()).toBe(treeBefore);
    expect(input('condition-attribute').value).toBe('');

    dialog.answer('cancel');
    flushMicrotasks();
    finish();
  }));

  it('condition form: a new operator asks once, and Cancel keeps the operator and its values', fakeAsync(() => {
    const condition = nodeTree.addNode(QueryNodeData.Condition.NodeName, entity);
    condition.setAttribute(AttributeData.Condition.Attribute, 'name');
    condition.setAttribute(AttributeData.Condition.Operator, 'in');
    nodeTree.addValueNodes(condition, ['a', 'b']);
    select(condition);
    editInEditor();
    const treeBefore = xml();
    const form = fixture.debugElement.query(By.directive(StringFormComponent)).componentInstance as StringFormComponent;

    form.operatorFormControl.setValue('eq', { emitModelToViewChange: false });
    settle();

    expect(dialog.questions).toEqual([{ reason: 'change' }]);
    expect(form.operatorFormControl.value).toBe('in');

    dialog.answer('cancel');
    flushMicrotasks();
    settle();

    expect(xml()).toBe(treeBefore);
    expect(value(condition, 'operator')).toBe('in');
    expect(editorText.text).toBe('<fetch top="99" />');
    finish();
  }));

  it('condition form: a new operator after Discard removes the values once', fakeAsync(() => {
    const condition = nodeTree.addNode(QueryNodeData.Condition.NodeName, entity);
    condition.setAttribute(AttributeData.Condition.Attribute, 'name');
    condition.setAttribute(AttributeData.Condition.Operator, 'in');
    nodeTree.addValueNodes(condition, ['a', 'b']);
    select(condition);
    editInEditor();
    const form = fixture.debugElement.query(By.directive(StringFormComponent)).componentInstance as StringFormComponent;

    form.operatorFormControl.setValue('eq', { emitModelToViewChange: false });
    dialog.answer('discard');
    flushMicrotasks();
    settle();

    expect(dialog.questions.length).toBe(1);
    expect(value(condition, 'operator')).toBe('eq');
    expect(xml()).not.toContain('<value>');
    finish();
  }));

  it('value form: the text of a value node is not written before the answer', fakeAsync(() => {
    const condition = nodeTree.addNode(QueryNodeData.Condition.NodeName, entity);
    condition.setAttribute(AttributeData.Condition.Operator, 'in');
    const [valueNode] = nodeTree.addValueNodes(condition, ['a']);
    select(valueNode);
    editInEditor();

    expectAskedBeforeChange('valuenodeinnertext', valueNode, 'value-text', 'b');
    finish();
  }));

  it('order form: the descending checkbox does not change the order before the answer', fakeAsync(() => {
    const order = nodeTree.addNode(QueryNodeData.Order.NodeName, entity);
    select(order);
    editInEditor();
    const treeBefore = xml();

    click('#descending-checkbox');

    expect(dialog.questions.length).toBe(1);
    expect(xml()).toBe(treeBefore);

    dialog.answer('cancel');
    flushMicrotasks();
    finish();
  }));

  it('link-entity form: the alias is not written before the answer', fakeAsync(() => {
    const link = nodeTree.addNode(QueryNodeData.Link.NodeName, entity);
    select(link);
    editInEditor();

    expectAskedBeforeChange('alias', link, 'link-alias', 'l');
    finish();
  }));

  describe('the Link type of a link-entity', () => {
    function pickLinkType(link: QueryNode, type: string): void {
      const control = fixture.debugElement.query(By.directive(LinkEntityFormComponent)).componentInstance.linkTypeFormControl;
      // The select writes its pick as a change that comes from the view
      control.setValue(type, { emitModelToViewChange: false });
      settle();
    }

    it('asks before the type is written, and Discard writes it once', fakeAsync(() => {
      const link = nodeTree.addNode(QueryNodeData.Link.NodeName, entity);
      select(link);
      editInEditor();
      const treeBefore = xml();

      pickLinkType(link, 'outer');

      expect(dialog.questions).toEqual([{ reason: 'change' }]);
      expect(xml()).toBe(treeBefore);
      expect(value(link, 'link-type')).toBeFalsy();

      dialog.answer('discard');
      flushMicrotasks();
      settle();

      expect(editor.showTree).toHaveBeenCalledTimes(1);
      expect(value(link, 'link-type')).toBe('outer');
      finish();
    }));

    it('keeps the type after Cancel', fakeAsync(() => {
      const link = nodeTree.addNode(QueryNodeData.Link.NodeName, entity);
      select(link);
      editInEditor();
      const treeBefore = xml();

      pickLinkType(link, 'outer');
      dialog.answer('cancel');
      flushMicrotasks();
      settle();

      expect(xml()).toBe(treeBefore);
      expect(value(link, 'link-type')).toBeFalsy();
      finish();
    }));
  });

  describe('the clear button of a field', () => {
    const cases = [
      { form: 'attribute form', data: AttributeData.Attribute.Alias, id: 'attribute-alias', button: 'button[aria-label="Clear"]', nodeName: QueryNodeData.Attribute.NodeName },
      { form: 'link-entity form', data: AttributeData.Link.Alias, id: 'link-alias', button: 'button[aria-label="Clear alias"]', nodeName: QueryNodeData.Link.NodeName }
    ];

    cases.forEach(({ form, data, id, button, nodeName }) => {
      const attribute = 'alias';
      function showWithAlias(): QueryNode {
        const node = nodeTree.addNode(nodeName, entity);
        node.setAttribute(data, 'kept');
        select(node);
        editInEditor();
        return node;
      }

      function pressClear(selector: string): void {
        // A click on the button focuses it, as the user's click does
        fixture.nativeElement.querySelector(selector).focus();
        click(selector);
      }

      it(`${form}: Discard clears the value once and gives the focus to the field`, fakeAsync(() => {
        const node = showWithAlias();

        pressClear(button);

        expect(dialog.questions).toEqual([{ reason: 'change' }]);
        expect(value(node, attribute)).toBe('kept');

        dialog.answer('discard');
        flushMicrotasks();
        settle();
        tick();

        expect(value(node, attribute)).toBe('');
        expect(input(id).value).toBe('');
        expect(document.activeElement).toBe(input(id));
        finish();
      }));

      it(`${form}: Cancel keeps the value`, fakeAsync(() => {
        const node = showWithAlias();

        pressClear(button);
        dialog.answer('cancel');
        flushMicrotasks();
        settle();
        tick();

        expect(value(node, attribute)).toBe('kept');
        expect(input(id).value).toBe('kept');
        expect(document.activeElement).toBe(fixture.nativeElement.querySelector(button));
        finish();
      }));
    });
  });

  describe('the buttons of the nodes', () => {
    it('the Link button of a filter asks first, and Discard adds the link once', fakeAsync(() => {
      const filter = nodeTree.addNode(QueryNodeData.Filter.NodeName, entity);
      select(filter);
      editInEditor();
      const treeBefore = xml();

      click('app-quick-actions button[aria-label="Add link"]');

      expect(dialog.questions).toEqual([{ reason: 'change' }]);
      expect(xml()).toBe(treeBefore);
      expect(xml()).not.toContain('<link-entity');

      dialog.answer('discard');
      flushMicrotasks();
      settle();

      expect((xml().match(/<link-entity/g) ?? []).length).toBe(1);
      finish();
    }));

    it('adding a child asks first, and Parse leaves the tree as it is', fakeAsync(() => {
      select(entity);
      editInEditor();
      const treeBefore = xml();

      click('app-quick-actions button[aria-label="Add attribute"]');

      expect(dialog.questions).toEqual([{ reason: 'change' }]);
      expect(xml()).toBe(treeBefore);

      dialog.answer('parse');
      flushMicrotasks();

      expect(editor.parse).toHaveBeenCalledTimes(1);
      expect(xml()).toBe(treeBefore);
      finish();
    }));

    it('adding a child after Discard adds one node', fakeAsync(() => {
      select(entity);
      editInEditor();

      click('app-quick-actions button[aria-label="Add attribute"]');
      dialog.answer('discard');
      flushMicrotasks();
      settle();

      expect(xml()).toContain('<attribute');
      expect((xml().match(/<attribute/g) ?? []).length).toBe(1);
      finish();
    }));

    it('deleting a node asks first, and Cancel keeps it', fakeAsync(() => {
      const attribute = nodeTree.addNode(QueryNodeData.Attribute.NodeName, entity);
      select(attribute);
      editInEditor();
      const treeBefore = xml();

      click('app-node-actions button[aria-label="Delete node"]');

      expect(dialog.questions.length).toBe(1);
      dialog.answer('cancel');
      flushMicrotasks();

      expect(xml()).toBe(treeBefore);
      finish();
    }));
  });
});
