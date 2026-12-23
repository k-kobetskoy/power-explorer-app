import { DestroyRef } from '@angular/core';
import { TestBed, fakeAsync, flush, tick } from '@angular/core/testing';
import { FormControl } from '@angular/forms';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { xml } from '@codemirror/lang-xml';
import { setAttribute } from '../../../core/field-commands';
import { removeNode } from '../../../core/structure-commands';
import { indexOf } from '../../../core/tree-index';
import { BuilderCommandsService } from '../../../services/builder-commands.service';
import { NodeTreeService } from '../../../services/node-tree.service';
import { provideQueryBuilderTesting } from '../../../services/query-builder-test-providers';
import { XmlParseService } from '../../../services/xml-parsing-services/xml-parse.service';
import { QueryStore } from '../../../store/query-store';
import { NodeBinding } from './node-binding';

describe('Binding of a form to its node (PER-248)', () => {
  let nodeTree: NodeTreeService;
  let store: QueryStore;
  let commands: BuilderCommandsService;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: provideQueryBuilderTesting() });
    nodeTree = TestBed.inject(NodeTreeService);
    store = TestBed.inject(QueryStore);
    commands = TestBed.inject(BuilderCommandsService);
  });

  const bindingOf = (id: string) => new NodeBinding(store, id, TestBed.inject(DestroyRef));

  /** Selected, because a new filter comes with a selected condition, and that form has not moved to the store yet. */
  function addFilter(): string {
    commands.addNode('Filter', store.state.tree.children[0].id);
    tick();
    const id = indexOf(store.state.tree).parentOf.get(store.state.selectedId)!.id;
    commands.select(id);
    tick();
    return id;
  }

  it('writes the value of the control, and does not write it back into the control', fakeAsync(() => {
    const binding = bindingOf(addFilter());
    const control = new FormControl('');
    binding.bind(control, 'type');
    const setValue = vi.spyOn(control, 'setValue');

    control.setValue('or');

    expect(binding.value('type')).toBe('or');
    expect(setValue).toHaveBeenCalledTimes(1);
    flush();
  }));

  it('shows a write made elsewhere, and does not answer it with a command', fakeAsync(() => {
    const id = addFilter();
    const control = new FormControl('');
    bindingOf(id).bind(control, 'type');
    const dispatch = vi.spyOn(store, 'dispatch');

    store.dispatch(setAttribute(id, 'type', 'or'));

    expect(control.value).toBe('or');
    expect(dispatch).toHaveBeenCalledTimes(1);
    flush();
  }));

  it('drops a write made for the query as it was before Undo', fakeAsync(() => {
    const id = addFilter();
    store.dispatch(setAttribute(id, 'type', 'or'));
    tick();
    const binding = bindingOf(id);

    store.undo();
    binding.dispatch(setAttribute(id, 'type', 'or'));

    expect(binding.value('type')).toBeUndefined();
    flush();
  }));

  it('takes the epoch of a Parse that the store has not read yet', fakeAsync(() => {
    const view = new EditorView({ state: EditorState.create({
      doc: '<fetch><entity name="account"><filter /></entity></fetch>', extensions: [xml()] }) });
    expect(TestBed.inject(XmlParseService).parseXmlManually(view).success).toBe(true);
    const filter = [...nodeTree.getNodeTree().value].find(node => node.tagName === 'filter')!;

    const binding = bindingOf(filter.id);
    binding.dispatch(setAttribute(filter.id, 'type', 'or'));

    expect(binding.value('type')).toBe('or');
    view.destroy();
    flush();
  }));

  it('does nothing once the node is gone', fakeAsync(() => {
    const id = addFilter();
    const binding = bindingOf(id);
    const control = new FormControl('');
    binding.bind(control, 'type');
    store.dispatch(removeNode(id));
    const tree = store.state.tree;

    control.setValue('or');

    expect(binding.value('type')).toBeUndefined();
    expect(store.state.tree).toBe(tree);
    flush();
  }));

  it('leaves no new-node mark after Undo, though the node keeps its id', fakeAsync(() => {
    const id = addFilter();
    expect(nodeTree.isNewNode(nodeTree.findNode(id)!)).toBe(true);
    store.dispatch(setAttribute(id, 'type', 'or'));
    tick();

    commands.undo();
    void store.state;

    expect(nodeTree.isNewNode(nodeTree.findNode(id)!)).toBe(false);
    flush();
  }));
});
