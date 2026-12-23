import { Component } from '@angular/core';
import { ComponentFixture, TestBed, discardPeriodicTasks, fakeAsync, flush, flushMicrotasks, tick } from '@angular/core/testing';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { xml } from '@codemirror/lang-xml';
import { HlmDialogService } from '@spartan-ng/helm/dialog';
import { of } from 'rxjs';
import { ControlPanelComponent } from '../control-panel/control-panel.component';
import { QueryNode } from '../models/query-node';
import { QueryNodeData } from '../models/constants/query-node-data';
import { AttributeData } from '../models/constants/attribute-data';
import { BuilderCommandsService } from '../services/builder-commands.service';
import { BuilderUiEventsService } from '../services/builder-ui-events.service';
import { EditorTextService } from '../services/editor-text.service';
import { EntityEntityService } from '../services/entity-services/entity-entity.service';
import { NodeTreeService } from '../services/node-tree.service';
import { provideQueryBuilderTesting } from '../services/query-builder-test-providers';
import { HISTORY_SETTLE_MS, QueryHistoryService } from '../services/query-history.service';
import { renderFetchXml } from '../services/query-render.service';
import { ShortcutRegistryService } from '../services/shortcuts/shortcut-registry.service';
import { UnparsedEditsService } from '../services/unparsed-edits.service';
import { FakeDialogService, registerFakeEditor } from '../services/unparsed-edits-testing';
import { XmlParseService } from '../services/xml-parsing-services/xml-parse.service';
import { QueryStore } from '../store/query-store';
import { TreePanelComponent } from './tree-panel.component';

const QUERY = `
<fetch top="10" distinct="true">
  <!-- kept -->
  <entity name="account">
    <attribute name="name" alias="n" />
    <order attribute="name" descending="true" />
    <filter type="or">
      <condition attribute="statecode" operator="eq" value="0" />
      <condition attribute="accountid" operator="in"><value>1</value><value>2</value></condition>
      <condition entityname="c" attribute="lastname" operator="like" value="%a%" />
    </filter>
    <link-entity name="contact" from="parentcustomerid" to="accountid" alias="c" link-type="outer" intersect="true">
      <all-attributes />
    </link-entity>
  </entity>
</fetch>`;

@Component({ imports: [TreePanelComponent, ControlPanelComponent], template: '<app-tree-panel /><app-control-panel />' })
class BuilderPanesComponent { }

describe('Tree panel on the store (PER-247)', () => {
  let dialog: FakeDialogService;
  let nodeTree: NodeTreeService;
  let store: QueryStore;

  beforeEach(() => {
    dialog = new FakeDialogService();
    TestBed.configureTestingModule({
      imports: [BuilderPanesComponent],
      providers: [...provideQueryBuilderTesting(), { provide: HISTORY_SETTLE_MS, useValue: 0 }, { provide: HlmDialogService, useValue: dialog }]
    });
    vi.spyOn(TestBed.inject(EntityEntityService), 'getEntities').mockReturnValue(of([]));
    nodeTree = TestBed.inject(NodeTreeService);
    TestBed.inject(QueryHistoryService);
    store = TestBed.inject(QueryStore);
  });

  const root = (): QueryNode => nodeTree.getNodeTree().value.root;
  const text = (): string => renderFetchXml(root());
  const nodes = (): QueryNode[] => [...nodeTree.getNodeTree().value];
  const selected = (): QueryNode => nodeTree.selectedNode;
  /** The values as the old tree holds them: a number is not its text. */
  const written = () => nodes().map(node => node.attributes$.value.map(attribute => [attribute.editorName, attribute.value$.value]));

  function parse(query: string): void {
    const view = new EditorView({ state: EditorState.create({ doc: query.trim(), extensions: [xml()] }) });
    expect(TestBed.inject(XmlParseService).parseXmlManually(view).success).toBe(true);
    view.destroy();
    flushMicrotasks();
  }

  function addAttributes(...names: string[]): QueryNode[] {
    return names.map(name => {
      const node = nodeTree.addNode(QueryNodeData.Attribute.NodeName, root().next!);
      node.setAttribute(AttributeData.Attribute.Name, name);
      return node;
    });
  }

  function settle(fixture: ComponentFixture<unknown>): void {
    fixture.detectChanges();
    tick(100);
    fixture.detectChanges();
  }

  function render(): ComponentFixture<BuilderPanesComponent> {
    const fixture = TestBed.createComponent(BuilderPanesComponent);
    settle(fixture);
    return fixture;
  }

  function finish(fixture?: ComponentFixture<unknown>): void {
    fixture?.destroy();
    flush();
    discardPeriodicTasks();
  }

  describe('selecting a node', () => {
    it('does not change the query, with a click or with the keys', fakeAsync(() => {
      const before = text();
      parse(QUERY);
      const fixture = render();
      const parsed = { tree: store.state.tree, text: text(), written: written() };
      const rows = () => fixture.nativeElement.querySelectorAll('.tree-row') as NodeListOf<HTMLElement>;
      const count = nodes().length;
      expect(rows().length).toBe(count);

      for (let index = 0; index < count; index++) {
        rows()[index].click();
        settle(fixture);
        expect(selected()).toBe(nodes()[index]);
      }
      const registry = TestBed.inject(ShortcutRegistryService);
      registry.handlerFor('tree-first')!.run();
      for (let index = 0; index < count; index++) {
        settle(fixture);
        registry.handlerFor('tree-next')!.run();
      }
      settle(fixture);

      expect(store.state.tree).toBe(parsed.tree);
      expect(text()).toBe(parsed.text);
      expect(written()).toEqual(parsed.written);
      // The Parse is the only step
      store.undo();
      settle(fixture);
      expect(text()).toBe(before);
      finish(fixture);
    }));

    it('keeps the number that a form wrote, so one Undo takes it back', fakeAsync(() => {
      const fixture = render();
      const before = text();
      nodeTree.selectedNode$ = root();
      settle(fixture);
      const input = fixture.nativeElement.querySelector('#root-top') as HTMLInputElement;
      input.value = '7';
      input.dispatchEvent(new Event('input'));
      settle(fixture);
      const typed = written();

      store.dispatch(state => ({ state: { ...state, selectedId: state.tree.children[0].id } }));
      settle(fixture);
      expect(written()).toEqual(typed);

      store.undo();
      settle(fixture);
      expect(text()).toBe(before);
      finish(fixture);
    }));
  });

  describe('scrolling to the selected row', () => {
    it('happens when the selection or the whole query changes, not at an edit', fakeAsync(() => {
      const [first, second] = addAttributes('a', 'b');
      nodeTree.selectedNode$ = first;
      const scrolled = vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(() => undefined);
      const fixture = render();
      flushMicrotasks();

      scrolled.mockClear();
      first.setAttribute(AttributeData.Attribute.Name, 'ab');
      settle(fixture);
      expect(scrolled).not.toHaveBeenCalled();

      nodeTree.selectedNode$ = second;
      settle(fixture);
      expect(scrolled).toHaveBeenCalledTimes(1);

      scrolled.mockClear();
      store.undo();
      settle(fixture);
      expect(scrolled).toHaveBeenCalled();
      finish(fixture);
    }));
  });

  describe('keys', () => {
    it('say what Ctrl+/ did', fakeAsync(() => {
      const [attribute] = addAttributes('a');
      nodeTree.selectedNode$ = attribute;
      const toggle = TestBed.inject(ShortcutRegistryService).handlerFor('toggle-off')!;

      expect(toggle.run()).toEqual({ text: 'Turn off' });
      expect(attribute.disabled).toBe(true);
      expect(toggle.run()).toEqual({ text: 'Turn on' });
      expect(attribute.disabled).toBeFalsy();
      finish();
    }));

    it('select the next node after Delete, while a button selects the previous one', fakeAsync(() => {
      const [, middle, last] = addAttributes('a', 'b', 'c');
      const panel = TestBed.createComponent(TreePanelComponent).componentInstance;
      nodeTree.selectedNode$ = middle;
      TestBed.inject(ShortcutRegistryService).handlerFor('delete-node')!.run();
      expect(selected()).toBe(last);

      panel.removeNode(last.id);
      expect(selected().findAttribute('name')!.value$.value).toBe('a');
      finish();
    }));
  });

  describe('focus after a new node', () => {
    function withUnparsedText() {
      const editorText = TestBed.inject(EditorTextService);
      nodeTree.xmlRequest$.next(text());
      editorText.publish(text());
      registerFakeEditor(TestBed.inject(UnparsedEditsService), editorText, nodeTree);
      editorText.publish('<fetch />');
    }

    it('is asked for only when the node was added', fakeAsync(() => {
      const [attribute] = addAttributes('a');
      const commands = TestBed.inject(BuilderCommandsService);
      const events = TestBed.inject(BuilderUiEventsService);
      const form = vi.spyOn(events, 'requestFormFocus');
      let treeFocus = 0;
      TestBed.inject(UnparsedEditsService).focusTree$.subscribe(() => treeFocus++);
      withUnparsedText();
      const count = nodes().length;

      commands.addNode(QueryNodeData.Attribute.NodeName, root().next!.id);
      commands.duplicate(attribute.id);
      expect(form).not.toHaveBeenCalled();
      dialog.answer('cancel');
      flushMicrotasks();
      expect(nodes().length).toBe(count);
      expect(form).not.toHaveBeenCalled();
      expect(treeFocus).toBe(0);

      commands.addNode(QueryNodeData.Attribute.NodeName, root().next!.id);
      dialog.answer('discard');
      flushMicrotasks();
      expect(nodes().length).toBe(count + 1);
      expect(form).toHaveBeenCalledExactlyOnceWith('first-empty');
      finish();
    }));
  });
});
