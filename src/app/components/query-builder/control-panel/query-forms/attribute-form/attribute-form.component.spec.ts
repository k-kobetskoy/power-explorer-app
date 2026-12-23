import { ComponentFixture, TestBed, discardPeriodicTasks, fakeAsync, flush, flushMicrotasks, tick } from '@angular/core/testing';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { xml } from '@codemirror/lang-xml';
import { distinctUntilChanged, map, skip } from 'rxjs';
import { setAttribute } from '../../../core/field-commands';
import { attributeValue } from '../../../core/model-node';
import { render } from '../../../core/render';
import { removeNode } from '../../../core/structure-commands';
import { indexOf } from '../../../core/tree-index';
import { NodeTreeService } from '../../../services/node-tree.service';
import { provideQueryBuilderTesting } from '../../../services/query-builder-test-providers';
import { QueryHistoryService } from '../../../services/query-history.service';
import { XmlParseService } from '../../../services/xml-parsing-services/xml-parse.service';
import { QueryStore } from '../../../store/query-store';
import { AttributeFormComponent } from './attribute-form.component';

describe('The attribute form on the store (PER-249)', () => {
  let store: QueryStore;
  let history: QueryHistoryService;
  let nodeTree: NodeTreeService;
  let fixture: ComponentFixture<AttributeFormComponent>;
  let form: AttributeFormComponent;
  let view: EditorView;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: provideQueryBuilderTesting() });
    store = TestBed.inject(QueryStore);
    history = TestBed.inject(QueryHistoryService);
    nodeTree = TestBed.inject(NodeTreeService);
  });

  afterEach(() => view?.destroy());

  const attributeIds = () => indexOf(store.state.tree).nodes.filter(node => node.tag === 'attribute').map(node => node.id);
  const valueOf = (id: string, name: string) => attributeValue(indexOf(store.state.tree).byId.get(id)!, name);
  const queryText = () => render(store.state.tree).text;
  const undoSteps = () => history['undoSteps'].length;

  /** Loads the query and opens the form of its first attribute, which gets selected. */
  function open(columns: string): string {
    view = new EditorView({ state: EditorState.create({
      doc: `<fetch aggregate="true"><entity name="account">${columns}</entity></fetch>`, extensions: [xml()] }) });
    expect(TestBed.inject(XmlParseService).parseXmlManually(view).success).toBe(true);
    tick();

    const id = attributeIds()[0];
    nodeTree.selectedNode$ = nodeTree.findNode(id)!;
    fixture = TestBed.createComponent(AttributeFormComponent);
    form = fixture.componentInstance;
    fixture.componentRef.setInput('nodeId', id);
    settle();
    return id;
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

  const aliasInput = () => fixture.nativeElement.querySelector('#attribute-alias') as HTMLInputElement;

  function typeInto(input: HTMLInputElement, text: string): void {
    input.value = text;
    input.dispatchEvent(new Event('input'));
  }

  it('changes the role in one undo step, one state and one query text', fakeAsync(() => {
    const id = open('<attribute name="createdon" alias="d" groupby="true" dategrouping="month" usertimezone="false" />');
    const before = queryText();
    const steps = undoSteps();
    let states = 0;
    store.state$.pipe(skip(1)).subscribe(() => states++);
    const texts: string[] = [];
    store.tree$.pipe(map(tree => render(tree).text), distinctUntilChanged(), skip(1)).subscribe(text => texts.push(text));
    let treeChanges = 0;
    nodeTree.treeChanged$.subscribe(() => treeChanges++);

    form.roleControl.setValue('sum');
    settle();

    expect(undoSteps()).toBe(steps + 1);
    expect(states).toBe(1);
    expect(treeChanges).toBe(1);
    expect(texts).toHaveLength(1);
    expect(texts[0]).toContain('<attribute name="createdon" alias="d" aggregate="sum" />');
    expect(valueOf(id, 'groupby')).toBeUndefined();

    store.undo();
    expect(queryText()).toBe(before);
    finish();
  }));

  it('writes each letter at once, and the word is one undo step', fakeAsync(() => {
    const id = open('<attribute name="revenue" />');
    const steps = undoSteps();
    const input = aliasInput();
    input.focus();

    for (const text of ['t', 'to', 'tot', 'tota', 'total']) {
      typeInto(input, text);
      expect(valueOf(id, 'alias')).toBe(text);
      tick(100);
    }

    expect(undoSteps()).toBe(steps + 1);
    store.undo();
    expect(valueOf(id, 'alias')).toBeUndefined();
    finish();
  }));

  it('keeps the last letter when the form goes with its node right after it', fakeAsync(() => {
    const id = open('<attribute name="revenue" />');

    typeInto(aliasInput(), 'total');
    fixture.destroy();

    expect(valueOf(id, 'alias')).toBe('total');
    flush();
    discardPeriodicTasks();
  }));

  it('does not write to a removed node', fakeAsync(() => {
    const id = open('<attribute name="revenue" />');
    store.dispatch(removeNode(id));
    const tree = store.state.tree;

    form.attributeForm.get('alias')!.setValue('total');
    form.roleControl.setValue('sum');
    flushMicrotasks();

    expect(store.state.tree).toBe(tree);
    finish();
  }));

  it('writes nothing when it opens a column with both roles, and keeps one after a pick', fakeAsync(() => {
    let treeChanges = 0;
    nodeTree.treeChanged$.subscribe(() => treeChanges++);
    const id = open('<attribute name="name" alias="n" groupby="true" aggregate="count" />');
    const steps = undoSteps();

    expect(form.roleControl.value).toBe('groupby+count');
    expect(treeChanges).toBe(0);
    expect(valueOf(id, 'groupby')).toBe('true');
    expect(valueOf(id, 'aggregate')).toBe('count');

    form.roleControl.setValue('count');
    settle();

    expect(undoSteps()).toBe(steps + 1);
    expect(valueOf(id, 'groupby')).toBeUndefined();
    finish();
  }));

  it('reads the role without the spaces around it', fakeAsync(() => {
    open('<attribute name="revenue" aggregate=" sum " />');

    expect(form.roleControl.value).toBe('sum');
    finish();
  }));

  it('suggests an alias that no other column uses, also after another column changes', fakeAsync(() => {
    open('<attribute name="revenue" aggregate="sum" /><attribute name="city" />');
    let suggestion: string | null = null;
    form.aliasSuggestion$.subscribe(value => suggestion = value);
    expect(suggestion).toBe('revenue_sum');

    store.dispatch(setAttribute(attributeIds()[1], 'alias', 'revenue_sum'));

    expect(suggestion).toBe('revenue_sum_2');
    finish();
  }));
});
