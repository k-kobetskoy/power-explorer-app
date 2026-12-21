import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { CompletionContext, CompletionResult, CompletionSource } from '@codemirror/autocomplete';
import { undo, undoDepth } from '@codemirror/commands';
import { forceLinting, forEachDiagnostic } from '@codemirror/lint';
import { EditorView } from '@codemirror/view';
import { provideIcons } from '@ng-icons/core';
import { lucideArrowLeftRight } from '@ng-icons/lucide';
import { CodeEditorComponent, fetchXmlElementSpecs } from './code-editor.component';
import { NodeTreeService } from '../services/node-tree.service';
import { SkipValidationService } from '../services/skip-validation.service';
import { EditorTextService } from '../services/editor-text.service';
import { EditorHandle, UnparsedEditsService } from '../services/unparsed-edits.service';
import { provideQueryBuilderTesting } from '../services/query-builder-test-providers';

describe('CodeEditorComponent', () => {
  let fixture: ComponentFixture<CodeEditorComponent>;
  let nodeTree: NodeTreeService;
  let skipValidation: SkipValidationService;
  let view: EditorView;
  let unparsedEdits: UnparsedEditsService;

  /** What the tree renders into the editor, as the render debounce publishes it. */
  function render(text: string): void {
    nodeTree.xmlRequest$.next(text);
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
    expect(view.state.doc.toString()).toBe(nodeTree.xmlRequest$.value);

    type(' ');
    expect(undoDepth(view.state)).toBe(1);
    undo(view);
    expect(view.state.doc.toString()).toBe(nodeTree.xmlRequest$.value);
  });

  describe('edits the tree does not have', () => {
    it('are marked, and the mark goes when the text is the tree again', () => {
      const mark = () => (fixture.nativeElement as HTMLElement).querySelector('[data-testid="unparsed-edits-mark"]').textContent.trim();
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
      expect(unparsedEdits.hasEdits).toBeTrue();
    });

    it('stay marked when the text goes back to what the tree showed before the render', () => {
      render('<fetch />');
      type('<!-- note -->', 0);
      render('<fetch top="5" />');

      view.dispatch({ changes: { from: 0, to: 13, insert: '' } });

      expect(view.state.doc.toString()).toBe('<fetch />');
      expect(unparsedEdits.hasEdits).toBeTrue();
    });

    it('are replaced when the user discards them', () => {
      render('<fetch />');
      type('<!-- note -->', 0);

      handle().showTree();

      expect(view.state.doc.toString()).toBe(nodeTree.xmlRequest$.value);
      expect(unparsedEdits.hasEdits).toBeFalse();
    });

    it('are replaced by the tree that is parsed from them', () => {
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: '<fetch top="3"><entity name="account"/></fetch>' } });

      const result = handle().parse({ queryNotRun: false });

      expect(result.success).toBeTrue();
      expect(view.state.doc.toString()).toBe('<fetch top="3">\n  <entity name="account" />\n</fetch>');
      expect(unparsedEdits.hasEdits).toBeFalse();
    });
  });

  it('keeps the comments of the text through Parse, and the editor is not marked afterwards (PER-123)', () => {
    const commented = '<!-- top -->\n<fetch>\n  <entity name="account">\n    <attribute name="name" /> <!-- name -->\n    <!-- last -->\n  </entity>\n</fetch>\n<!-- end -->';
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: commented } });
    expect(unparsedEdits.hasEdits).toBeTrue();

    const result = handle().parse({ queryNotRun: false });

    expect(result.success).toBeTrue();
    expect(view.state.doc.toString()).toBe(commented);
    expect(unparsedEdits.hasEdits).toBeFalse();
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
    expect(conditionAttributes).toEqual(jasmine.arrayContaining(['attribute', 'operator', 'value']));
    expect(conditionAttributes).not.toContain('valuenodeinnertext');
  });

  it('completes the values of an attribute that has a fixed list, and nothing for one that has not', async () => {
    const operators = await complete('<fetch><entity name="account"><filter><condition operator="');
    expect(operators).toEqual(jasmine.arrayContaining(['eq', 'not-null']));

    expect(await complete('<fetch><entity name="account"><filter type="')).toEqual(['and', 'or']);
    expect(await complete('<fetch><entity alias="')).toEqual([]);
  });
});

describe('fetchXmlElementSpecs (PER-70)', () => {
  it('lets the editor complete a link-entity inside a filter, next to a condition and a filter', () => {
    const filter = fetchXmlElementSpecs().find(spec => spec.name === 'filter');

    expect(filter.children).toEqual(['condition', 'filter', 'link-entity']);
  });
});
