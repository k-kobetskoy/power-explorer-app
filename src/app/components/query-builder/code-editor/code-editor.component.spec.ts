import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { CompletionContext, CompletionResult, CompletionSource } from '@codemirror/autocomplete';
import { undo, undoDepth } from '@codemirror/commands';
import { forceLinting, forEachDiagnostic } from '@codemirror/lint';
import { foldEffect, unfoldAll } from '@codemirror/language';
import { EditorView } from '@codemirror/view';
import { Transaction } from '@codemirror/state';
import { provideIcons } from '@ng-icons/core';
import { lucideArrowLeftRight } from '@ng-icons/lucide';
import { CodeEditorComponent, fetchXmlElementSpecs } from './code-editor.component';
import { NodeTreeService } from '../services/node-tree.service';
import { SkipValidationService } from '../services/skip-validation.service';
import { EditorTextService } from '../services/editor-text.service';
import { THEME_STORAGE_KEY, ThemeService } from 'src/app/services/theme.service';
import { isLineVisible } from './node-highlight';
import { EditorHandle, UnparsedEditsService } from '../services/unparsed-edits.service';
import { provideQueryBuilderTesting } from '../services/query-builder-test-providers';
import { QueryNode } from '../models/query-node';
import { AttributeData } from '../models/constants/attribute-data';
import { QueryNodeData } from '../models/constants/query-node-data';
import { QueryActionsService } from '../services/shortcuts/query-actions.service';
import { SHORTCUT_KEYS_STORAGE_KEY, ShortcutKeysService } from '../services/shortcuts/shortcut-keys.service';
import { isMacPlatform } from '../services/shortcuts/shortcut-table';
import { queryText } from '../services/query-model-testing';
import { QueryHistoryService } from '../services/query-history.service';
import { QueryStore } from '../store/query-store';

describe('CodeEditorComponent', () => {
  let fixture: ComponentFixture<CodeEditorComponent>;
  let nodeTree: NodeTreeService;
  let skipValidation: SkipValidationService;
  let view: EditorView;
  let unparsedEdits: UnparsedEditsService;

  /** Gives the editor a render of the tree, as a change of the tree does. */
  function render(text: string): void {
    (fixture.componentInstance as any).renderFromTree({ text, spans: new Map() });
  }

  /** The editor registers itself with the service, which is how Execute and the forms reach it. */
  function handle(): EditorHandle {
    return (unparsedEdits as unknown as { editor$: { value: EditorHandle } }).editor$.value;
  }

  function type(text: string, at = view.state.doc.length): void {
    view.dispatch({ changes: { from: at, insert: text }, userEvent: 'input.type' });
  }

  function diagnostics(): { severity: string; message: string }[] {
    const found: { severity: string; message: string }[] = [];
    forEachDiagnostic(view.state, d => found.push({ severity: d.severity, message: d.message }));
    return found;
  }

  async function complete(doc: string): Promise<string[]> {
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: doc } });
    const pos = doc.length;
    const sources = view.state.languageDataAt<CompletionSource>('autocomplete', pos);
    const results = await Promise.all(sources.map(source =>
      Promise.resolve(source(new CompletionContext(view.state, pos, true)))));
    return results.filter((r): r is CompletionResult => !!r).flatMap(r => r.options.map(o => o.label));
  }

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [...provideQueryBuilderTesting(), provideIcons({ lucideArrowLeftRight })]
    });
    nodeTree = TestBed.inject(NodeTreeService);
    skipValidation = TestBed.inject(SkipValidationService);
    unparsedEdits = TestBed.inject(UnparsedEditsService);
    fixture = TestBed.createComponent(CodeEditorComponent);
    fixture.detectChanges();
    view = (fixture.componentInstance as any).editorView;
  });

  afterEach(() => fixture.destroy());

  it('tells how to leave the editor with the keyboard', () => {
    expect(view.contentDOM.getAttribute('aria-description')).toBe('Tab indents. To leave the editor, press Esc, then Tab.');
  });

  describe('the Execute and Parse keys (PER-126)', () => {
    const mod = isMacPlatform() ? { metaKey: true } : { ctrlKey: true };
    let actions: QueryActionsService;
    const execute = vi.fn().mockName('execute');

    function press(init: KeyboardEventInit): KeyboardEvent {
      const event = new KeyboardEvent('keydown', { key: 'Enter', keyCode: 13, bubbles: true, cancelable: true, ...init });
      view.contentDOM.dispatchEvent(event);
      return event;
    }

    afterEach(() => localStorage.removeItem(SHORTCUT_KEYS_STORAGE_KEY));

    beforeEach(() => {
      localStorage.removeItem(SHORTCUT_KEYS_STORAGE_KEY);
      execute.mockReset().mockReturnValue({ text: 'Execute' });
      actions = TestBed.inject(QueryActionsService);
      actions.register('execute', { run: execute });
      // Not a render of the tree: the editor then marks the node lines of that tree, which this text does not have
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: '<fetch />' }, annotations: Transaction.addToHistory.of(false) });
    });

    it('run Execute on Ctrl+Enter, and the editor gets no blank line', () => {
      const event = press(mod);

      expect(execute).toHaveBeenCalledOnce();
      expect(event.defaultPrevented).toBe(true);
      expect(view.state.doc.toString()).toBe('<fetch />');
    });

    it('run Parse on Ctrl+Shift+Enter through the button code', () => {
      const parse = vi.spyOn(fixture.componentInstance, 'parseXml').mockReturnValue({ success: true, errors: [] });

      const event = press({ ...mod, shiftKey: true });

      expect(parse).toHaveBeenCalledOnce();
      expect(execute).not.toHaveBeenCalled();
      expect(event.defaultPrevented).toBe(true);
    });

    it('leave Enter and Shift+Enter to type a new line, as before', () => {
      view.dispatch({ selection: { anchor: 3 } });

      press({});
      expect(view.state.doc.lines).toBe(2);

      press({ shiftKey: true });
      expect(view.state.doc.lines).toBe(3);
      expect(execute).not.toHaveBeenCalled();
    });

    it('offers Parse only while the Xml tab is on the screen', () => {
      const parse = actions.get('parse')!;
      fixture.nativeElement.style.height = '200px';
      view.dom.style.height = '200px';
      expect(parse.canRun!()).toBe(true);

      fixture.nativeElement.style.display = 'none';
      expect(parse.canRun!()).toBe(false);
    });

    it('follow the keys the user chose, at once: the new key runs Execute, and Ctrl+Enter is a blank line again', () => {
      TestBed.inject(ShortcutKeysService).assign('execute', 0, 'Mod+E');

      press({ ...mod, key: 'e', keyCode: 69 });
      expect(execute).toHaveBeenCalledTimes(1);
      expect(view.state.doc.toString()).toBe('<fetch />');

      view.dispatch({ selection: { anchor: 3 } });
      press(mod);
      expect(execute).toHaveBeenCalledTimes(1);
      expect(view.state.doc.lines).toBe(2);
    });

    it('follow the keys of Undo: the editor undoes its own text by the new key', () => {
      TestBed.inject(ShortcutKeysService).assign('undo', 0, 'Mod+J');
      type('<!-- note -->', 0);

      press({ ...mod, key: 'j', keyCode: 74 });

      expect(view.state.doc.toString()).toBe('<fetch />');
    });

    it('names the key of Parse in the tooltip of the button, and follows the user', () => {
      const tips: string[] = [];
      fixture.componentInstance.parseTooltip$.subscribe(text => tips.push(text));
      expect(tips.at(-1)).toMatch(/^Load the XML into the query tree \((Ctrl|Cmd)\+Shift\+Enter\)\. From the editor: Esc, then Tab\.$/);

      const keys = TestBed.inject(ShortcutKeysService);
      keys.assign('parse', 0, 'Mod+P');
      expect(tips.at(-1)).toMatch(/^Load the XML into the query tree \((Ctrl|Cmd)\+P\)\. From the editor: Esc, then Tab\.$/);

      keys.remove('parse', 'Mod+P');
      expect(tips.at(-1)).toBe('Load the XML into the query tree. From the editor: Esc, then Tab.');
    });

    it('stops offering Parse when the editor is gone', () => {
      fixture.destroy();

      expect(actions.get('parse')).toBeUndefined();
    });
  });

  it('publishes its text for the code that runs the text, and clears it when destroyed', () => {
    const editorText = TestBed.inject(EditorTextService);

    render('<fetch />');
    type('<!-- note -->', 0);
    expect(editorText.text).toBe('<!-- note --><fetch />');

    fixture.destroy();
    expect(editorText.text).toBe('');
  });

  it('keeps the selection when the tree renders the same text', () => {
    const text = '<fetch>\n  <entity name="account" />\n</fetch>';
    render(text);
    view.dispatch({ selection: { anchor: 12 } });
    render(text);
    expect(view.state.doc.toString()).toBe(text);
    expect(view.state.selection.main.head).toBe(12);
  });

  it('keeps the selection and the scroll position when the tree changes a part of the text', () => {
    const lines = Array.from({ length: 200 }, (_, i) => `<attribute name="a${i}" />`);
    const before = ['<fetch>', '<entity name="account">', ...lines, '</entity>', '</fetch>'].join('\n');
    const after = before.replace('name="account"', 'name="contact"');
    view.dom.style.height = '200px';
    view.scrollDOM.style.overflow = 'auto';
    render(before);
    const head = before.indexOf('a100');
    view.dispatch({ selection: { anchor: head } });
    view.scrollDOM.scrollTop = 300;
    const scrollBefore = view.scrollDOM.scrollTop;

    render(after);

    expect(view.state.doc.toString()).toBe(after);
    expect(view.state.selection.main.head).toBe(head);
    expect(view.scrollDOM.scrollTop).toBe(scrollBefore);
  });

  it('has nothing to undo after the tree is shown again, and undoes its own typing as usual', () => {
    render('<fetch />');
    type(' ');
    expect(undoDepth(view.state)).toBe(1);

    handle().showTree();
    expect(undoDepth(view.state)).toBe(0);
    expect(undo(view)).toBe(false);
    expect(view.state.doc.toString()).toBe(queryText());

    type(' ');
    expect(undoDepth(view.state)).toBe(1);
    undo(view);
    expect(view.state.doc.toString()).toBe(queryText());
  });

  describe('with the query in the store (PER-246)', () => {
    const settle = () => new Promise<void>(resolve => setTimeout(resolve));
    const entity = () => nodeTree.getNodeTree().value.root.next!;
    const text = () => view.state.doc.toString();
    const rendering = () => vi.spyOn(fixture.componentInstance as any, 'renderFromTree');

    it('shows a burst of changes as one change of the text, and leaves the text alone when the XML stays the same', async () => {
      await settle();
      const shown: string[] = [];
      TestBed.inject(EditorTextService).text$.subscribe(value => shown.push(value));
      shown.length = 0;

      entity().setAttribute(AttributeData.Entity.Name, 'a');
      entity().setAttribute(AttributeData.Entity.Name, 'ab');
      entity().setAttribute(AttributeData.Entity.Name, 'account');
      await settle();
      expect(shown).toEqual([queryText()]);

      entity().setAttribute(AttributeData.Entity.Alias, '');
      await settle();
      expect(shown.length).toBe(1);
    });

    it('shows the query of before an Undo', async () => {
      await settle();
      nodeTree.addNode(QueryNodeData.Attribute.NodeName, entity());
      await settle();
      expect(text()).toContain('<attribute');

      TestBed.inject(QueryHistoryService).undo();
      await settle();

      expect(text()).not.toContain('<attribute');
      expect(unparsedEdits.hasEdits).toBe(false);
    });

    it('does not render for a selection or for a closed node', async () => {
      nodeTree.addNode(QueryNodeData.Attribute.NodeName, entity());
      await settle();
      const rendered = rendering();

      nodeTree.selectedNode$ = entity();
      await settle();
      nodeTree.toggleNode(entity());
      await settle();
      nodeTree.collapseAll();
      await settle();

      expect(rendered).not.toHaveBeenCalled();
    });

    it('changes neither the tree nor the text when Parse is refused', async () => {
      await settle();
      const store = TestBed.inject(QueryStore);
      const tree = store.state.tree;
      const broken = '<fetch><entity name="account"></fetch>';
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: broken } });

      expect(handle().parse({ queryNotRun: false }).success).toBe(false);
      await settle();

      expect(store.state.tree).toBe(tree);
      expect(text()).toBe(broken);
      expect(unparsedEdits.hasEdits).toBe(true);
    });

    it('shows the text of the tree again after a discard, although the tree did not change', async () => {
      await settle();
      const store = TestBed.inject(QueryStore);
      const tree = store.state.tree;
      const before = text();
      type('<!-- note -->', 0);

      handle().showTree();

      expect(text()).toBe(before);
      expect(store.state.tree).toBe(tree);
    });
  });

  describe('edits the tree does not have', () => {
    it('are marked, and the mark goes when the text is the tree again', () => {
      const mark = () => (fixture.nativeElement as HTMLElement).querySelector('[data-testid="unparsed-edits-mark"]')!.textContent.trim();
      fixture.detectChanges();
      expect(mark()).toBe('');

      type('<!-- note -->', 0);
      fixture.detectChanges();
      expect(mark()).toBe('Unparsed edits');

      view.dispatch({ changes: { from: 0, to: 13, insert: '' } });
      fixture.detectChanges();
      expect(mark()).toBe('');
    });

    it('are not replaced by a render from the tree', () => {
      render('<fetch />');
      type('<!-- note -->', 0);

      render('<fetch top="5" />');

      expect(view.state.doc.toString()).toBe('<!-- note --><fetch />');
      expect(unparsedEdits.hasEdits).toBe(true);
    });

    it('stay marked when the text goes back to what the tree showed before the render', () => {
      render('<fetch />');
      type('<!-- note -->', 0);
      render('<fetch top="5" />');

      view.dispatch({ changes: { from: 0, to: 13, insert: '' } });

      expect(view.state.doc.toString()).toBe('<fetch />');
      expect(unparsedEdits.hasEdits).toBe(true);
    });

    it('are replaced when the user discards them', () => {
      render('<fetch />');
      type('<!-- note -->', 0);

      handle().showTree();

      expect(view.state.doc.toString()).toBe(queryText());
      expect(unparsedEdits.hasEdits).toBe(false);
    });

    it('are replaced by the tree that is parsed from them', () => {
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: '<fetch top="3"><entity name="account"/></fetch>' } });

      const result = handle().parse({ queryNotRun: false });

      expect(result.success).toBe(true);
      expect(view.state.doc.toString()).toBe('<fetch top="3">\n  <entity name="account" />\n</fetch>');
      expect(unparsedEdits.hasEdits).toBe(false);
    });
  });

  describe('Parse while a field of the form has the focus (PER-248)', () => {
    let panel: HTMLElement;
    let field: HTMLInputElement;
    const text = (value: string) => view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: value } });

    beforeEach(() => {
      panel = document.body.appendChild(document.createElement('app-control-panel'));
      field = panel.appendChild(document.createElement('input'));
      // As a form that applies its text when the focus leaves
      field.addEventListener('blur', () => nodeTree.getNodeTree().value.root.setAttribute(AttributeData.Root.Top, '7'));
      field.focus();
    });

    afterEach(() => panel.remove());

    it('parses what the field writes as the focus leaves it', () => {
      fixture.componentInstance.parseXml();

      expect(queryText()).toContain('top="7"');
    });

    it('does not replace the text to parse with what the field writes', () => {
      text('<fetch top="3"><entity name="account"/></fetch>');

      fixture.componentInstance.parseXml();

      expect(queryText()).toContain('top="3"');
    });

    it('gives the focus back to the field when the text cannot be parsed', () => {
      text('<fetch>');

      expect(fixture.componentInstance.parseXml()!.success).toBe(false);
      expect(document.activeElement).toBe(field);
    });
  });

  it('keeps the comments of the text through Parse, and the editor is not marked afterwards (PER-123)', () => {
    const commented = '<!-- top -->\n<fetch>\n  <entity name="account">\n    <attribute name="name" /> <!-- name -->\n    <!-- last -->\n  </entity>\n</fetch>\n<!-- end -->';
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: commented } });
    expect(unparsedEdits.hasEdits).toBe(true);

    const result = handle().parse({ queryNotRun: false });

    expect(result.success).toBe(true);
    expect(view.state.doc.toString()).toBe(commented);
    expect(unparsedEdits.hasEdits).toBe(false);
  });

  describe('the lines of the selected node (PER-178)', () => {
    let entity: QueryNode;
    let attributes: QueryNode[];

    const nextTask = () => new Promise<void>(resolve => setTimeout(resolve));
    const nextFrame = () => new Promise<void>(resolve => requestAnimationFrame(() => resolve()));

    /** The highlight is set after the change that asks for it, and the editor scrolls in the next frame. */
    async function settle(): Promise<void> {
      await nextTask();
      await nextFrame();
      await nextFrame();
    }

    const filled = () => Array.from(view.dom.querySelectorAll('.cm-line.pe-node-tag-line')).map(line => line.textContent);
    const stripes = () => view.dom.querySelectorAll('.pe-node-stripe').length;

    /** An entity with attributes, rendered, with the editor at the top and its fill on the entity. */
    async function buildQuery(count: number): Promise<void> {
      entity = nodeTree.getNodeTree().value.root.next!;
      entity.setAttribute(AttributeData.Entity.Name, 'account');
      attributes = Array.from({ length: count }, (_, index) => {
        const node = nodeTree.addNode(QueryNodeData.Attribute.NodeName, entity);
        node.setAttribute(AttributeData.Attribute.Name, `a${index}`);
        return node;
      });
      nodeTree.selectedNode$ = entity;
      view.dom.style.height = '200px';
      await settle();
      view.scrollDOM.scrollTop = 0;
    }

    it('fills the two tag lines of a node with children, and marks the whole block in the gutter', async () => {
      await buildQuery(2);

      expect(filled()).toEqual(['  <entity name="account">', '  </entity>']);
      expect(stripes()).toBe(4);
    });

    it('follows the selection, and marks the single line of a node without children', async () => {
      await buildQuery(2);

      nodeTree.selectedNode$ = attributes[1];
      await settle();

      expect(filled()).toEqual(['    <attribute name="a1" />']);
      expect(stripes()).toBe(1);
    });

    it('marks nothing while there are edits the tree does not have, and again when the text is the tree again', async () => {
      await buildQuery(1);

      type('<!-- note -->', 0);
      await settle();
      expect(filled()).toEqual([]);
      expect(stripes()).toBe(0);

      view.dispatch({ changes: { from: 0, to: 13, insert: '' } });
      await settle();
      expect(filled()).toEqual(['  <entity name="account">', '  </entity>']);
    });

    it('stays on the same node when a form changes the XML', async () => {
      await buildQuery(2);
      nodeTree.selectedNode$ = attributes[1];
      await settle();

      attributes[1].setAttribute(AttributeData.Attribute.Name, 'renamed');
      await settle();

      expect(filled()).toEqual(['    <attribute name="renamed" />']);
    });

    it('marks the node where the text shown now has it, after an edit and after an Undo', async () => {
      await buildQuery(2);
      nodeTree.selectedNode$ = attributes[1];
      await settle();

      attributes[0].setAttribute(AttributeData.Attribute.Name, 'a_much_longer_name');
      await settle();
      expect(filled()).toEqual(['    <attribute name="a1" />']);

      TestBed.inject(QueryHistoryService).undo();
      await settle();

      const selected = nodeTree.selectedNode.findAttribute(AttributeData.Attribute.Name.EditorName)!.value$.value;
      expect(view.state.doc.toString()).toContain('<attribute name="a0" />');
      expect(filled()).toEqual([`    <attribute name="${selected}" />`]);
    });

    it('does not touch the text, the selection or the undo history', async () => {
      await buildQuery(2);
      type(' ', view.state.doc.length);
      view.dispatch({ changes: { from: view.state.doc.length - 1, to: view.state.doc.length, insert: '' } });
      handle().showTree();
      view.dispatch({ selection: { anchor: 5 } });
      const text = view.state.doc.toString();
      const depth = undoDepth(view.state);

      nodeTree.selectedNode$ = attributes[0];
      await settle();
      nodeTree.selectedNode$ = entity;
      await settle();

      expect(view.state.doc.toString()).toBe(text);
      expect(view.state.selection.main.head).toBe(5);
      expect(undoDepth(view.state)).toBe(depth);
    });

    it('scrolls to the opening tag of a node that is out of sight, once', async () => {
      await buildQuery(80);

      nodeTree.selectedNode$ = attributes[70];
      await settle();

      expect(view.scrollDOM.scrollTop).toBeGreaterThan(0);
      expect(isLineVisible(view, view.state.doc.line(74).from, 44)).toBe(true);
    });

    it('does not scroll for a node that is in sight', async () => {
      await buildQuery(80);

      nodeTree.selectedNode$ = attributes[1];
      await settle();

      expect(view.scrollDOM.scrollTop).toBe(0);
    });

    it('does not scroll while the focus is in the editor', async () => {
      await buildQuery(80);
      view.contentDOM.focus();

      nodeTree.selectedNode$ = attributes[70];
      await settle();

      expect(view.scrollDOM.scrollTop).toBe(0);
      expect(filled()).toEqual(['    <attribute name="a70" />']);
    });

    it('does not scroll when a form changes the XML, or when Parse replaces the nodes', async () => {
      await buildQuery(80);
      nodeTree.selectedNode$ = attributes[1];
      await settle();
      view.scrollDOM.scrollTop = 0;
      attributes[1].setAttribute(AttributeData.Attribute.Name, 'renamed');
      await settle();
      expect(view.scrollDOM.scrollTop).toBe(0);

      nodeTree.selectedNode$ = attributes[70];
      await settle();
      view.scrollDOM.scrollTop = 0;

      expect(handle().parse({ queryNotRun: false }).success).toBe(true);
      await settle();

      expect(view.scrollDOM.scrollTop).toBe(0);
      expect(filled()).toEqual(['    <attribute name="a70" />']);
    });

    it('does not scroll while there are edits the tree does not have', async () => {
      await buildQuery(80);
      type('<!-- note -->', 0);

      nodeTree.selectedNode$ = attributes[70];
      await settle();
      view.dispatch({ changes: { from: 0, to: 13, insert: '' } });
      await settle();

      expect(view.scrollDOM.scrollTop).toBe(0);
      expect(filled()).toEqual(['    <attribute name="a70" />']);
    });

    it('marks the line of the folded block that hides the node, and the node again once it is unfolded', async () => {
      await buildQuery(2);
      const text = view.state.doc.toString();
      view.dispatch({ effects: foldEffect.of({ from: text.indexOf('>') + 1, to: text.indexOf('\n</fetch>') }) });
      view.dispatch({ effects: foldEffect.of({ from: text.indexOf('>', text.indexOf('<entity')) + 1, to: text.indexOf('  </entity>') + 2 }) });
      nodeTree.selectedNode$ = attributes[1];
      await settle();

      expect(filled()).toEqual([]);
      expect(view.dom.querySelectorAll('.cm-line.pe-node-hidden').length).toBe(1);
      expect(stripes()).toBe(1);

      unfoldAll(view);
      await settle();

      expect(filled()).toEqual(['    <attribute name="a1" />']);
      expect(view.dom.querySelectorAll('.cm-line.pe-node-hidden').length).toBe(0);
    });

    it('draws the names of the tags darker in the light theme', async () => {
      await buildQuery(1);
      const tagColor = () => Array.from(view.dom.querySelectorAll<HTMLElement>('.cm-line span'))
        .filter(span => span.textContent === 'entity')
        .map(span => getComputedStyle(span).color);

      const theme = TestBed.inject(ThemeService);
      const previous = localStorage.getItem(THEME_STORAGE_KEY);
      try {
        theme.setPreference('light');
        await settle();

        expect(tagColor()).toEqual(['rgb(0, 107, 69)', 'rgb(0, 107, 69)']);
      } finally {
        if (previous === null) {
          localStorage.removeItem(THEME_STORAGE_KEY);
        } else {
          localStorage.setItem(THEME_STORAGE_KEY, previous);
        }
      }
    });
  });

  it('shows an unknown attribute as an error, and as a warning once Skip validation is on, without typing', fakeAsync(() => {
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: '<fetch><entity name="account" foo="1" /></fetch>' } });
    forceLinting(view);
    tick(1000);
    expect(diagnostics().map(d => d.severity)).toContain('error');

    skipValidation.set(true);
    tick(1000);
    const skipped = diagnostics().map(d => d.severity);
    expect(skipped).toContain('warning');
    expect(skipped).not.toContain('error');

    skipValidation.set(false);
    tick(1000);
    expect(diagnostics().map(d => d.severity)).toContain('error');
  }));

  it('completes entity inside fetch, and the attributes of condition', async () => {
    const insideFetch = await complete('<fetch>\n  <');
    expect(insideFetch).toContain('entity');
    expect(insideFetch).not.toContain('xml');

    const conditionAttributes = await complete('<fetch><entity name="account"><filter><condition ');
    expect(conditionAttributes).toEqual(expect.arrayContaining(['attribute', 'operator', 'value']));
    expect(conditionAttributes).not.toContain('valuenodeinnertext');
  });

  it('completes the values of an attribute that has a fixed list, and nothing for one that has not', async () => {
    const operators = await complete('<fetch><entity name="account"><filter><condition operator="');
    expect(operators).toEqual(expect.arrayContaining(['eq', 'not-null']));

    expect(await complete('<fetch><entity name="account"><filter type="')).toEqual(['and', 'or']);
    expect(await complete('<fetch><entity alias="')).toEqual([]);
  });
});

describe('fetchXmlElementSpecs (PER-70)', () => {
  it('lets the editor complete a link-entity inside a filter, next to a condition and a filter', () => {
    const filter = fetchXmlElementSpecs().find(spec => spec.name === 'filter');

    expect(filter!.children).toEqual(['condition', 'filter', 'link-entity']);
  });
});
