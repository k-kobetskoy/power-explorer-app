import { TestBed, discardPeriodicTasks, fakeAsync, flush, flushMicrotasks } from '@angular/core/testing';
import { HlmDialogService } from '@spartan-ng/helm/dialog';
import { NotificationService } from 'src/app/services/notification.service';
import { AttributeData } from '../models/constants/attribute-data';
import { QueryNodeData } from '../models/constants/query-node-data';
import { EditorTextService } from './editor-text.service';
import { NodeClipboardService } from './node-clipboard.service';
import { provideQueryBuilderTesting } from './query-builder-test-providers';
import { queryText } from './query-model-testing';
import { TestNode, testQuery } from './query-testing';
import { SkipValidationService } from './skip-validation.service';
import { FakeDialogService, registerFakeEditor } from './unparsed-edits-testing';
import { UnparsedEditsService } from './unparsed-edits.service';

describe('NodeClipboardService (PER-355)', () => {
  let service: NodeClipboardService;
  let dialog: FakeDialogService;
  let entity: TestNode;
  let attribute: TestNode;
  let writeText: ReturnType<typeof vi.fn>;
  let readText: ReturnType<typeof vi.fn>;
  let showError: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    dialog = new FakeDialogService();
    TestBed.configureTestingModule({
      providers: [...provideQueryBuilderTesting(), { provide: HlmDialogService, useValue: dialog }]
    });
    // The clipboard of the machine stays untouched
    writeText = vi.spyOn(navigator.clipboard, 'writeText').mockImplementation(() => Promise.resolve());
    readText = vi.spyOn(navigator.clipboard, 'readText').mockImplementation(() => Promise.resolve('<attribute name="city" />'));
    showError = vi.spyOn(TestBed.inject(NotificationService), 'showError').mockImplementation(() => undefined);

    const query = testQuery();
    entity = query.root.next!;
    entity.setAttribute(AttributeData.Entity.Name, 'account');
    attribute = query.addNode(QueryNodeData.Attribute.NodeName, entity);
    attribute.setAttribute(AttributeData.Attribute.Name, 'name');
    query.selectedNode = attribute;
    service = TestBed.inject(NodeClipboardService);
  });

  function finish(): void {
    flush();
    discardPeriodicTasks();
  }

  function editInEditor(): void {
    const editorText = TestBed.inject(EditorTextService);
    editorText.giveTreeText(queryText());
    registerFakeEditor(TestBed.inject(UnparsedEditsService), editorText);
    editorText.publish('<fetch top="99" />');
  }

  const clipboardEvent = (type: 'cut' | 'paste', text = ''): ClipboardEvent => {
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', text);
    return new ClipboardEvent(type, { clipboardData, cancelable: true });
  };

  const changes: [string, () => void][] = [
    ['Cut of the menu', () => void service.cut(attribute.id)],
    ['Paste of the menu', () => void service.paste(entity.id)],
    ['Ctrl+X', () => service.handle(clipboardEvent('cut'))],
    ['Ctrl+V', () => service.handle(clipboardEvent('paste', '<attribute name="city" />'))]
  ];

  for (const [name, change] of changes) {
    it(`leaves the query as it was after ${name} when the question about unparsed edits is cancelled`, fakeAsync(() => {
      editInEditor();
      const before = queryText();

      change();
      flushMicrotasks();
      expect(dialog.questions).toEqual([{ reason: 'change' }]);
      dialog.answer('cancel');
      flushMicrotasks();

      expect(queryText()).toBe(before);
      finish();
    }));
  }

  it('keeps the node and says so when the clipboard cannot be written', fakeAsync(() => {
    writeText.mockImplementation(() => Promise.reject(new Error('denied')));
    const before = queryText();

    void service.cut(attribute.id);
    flushMicrotasks();
    expect(showError.mock.lastCall![0]).toBe('Could not cut the node.');

    void service.copy(attribute.id);
    flushMicrotasks();
    expect(showError.mock.lastCall![0]).toBe('Could not copy the node.');

    expect(queryText()).toBe(before);
    finish();
  }));

  it('names the key to press when the clipboard cannot be read', fakeAsync(() => {
    readText.mockImplementation(() => Promise.reject(new Error('denied')));
    const before = queryText();

    void service.paste(entity.id);
    flushMicrotasks();

    expect(showError.mock.lastCall![0])
      .toMatch(/^Not pasted\. The browser did not allow reading the clipboard\. Press (Ctrl|Cmd)\+V instead\.$/);
    expect(queryText()).toBe(before);
    finish();
  }));

  it('keeps an unknown attribute of the pasted text while Skip validation is on', fakeAsync(() => {
    const paste = () => service.handle(clipboardEvent('paste', '<attribute name="city" unknown="1" />'));
    const before = queryText();

    paste();
    expect(showError.mock.lastCall![0]).toMatch(/^Not pasted\. /);
    expect(queryText()).toBe(before);

    TestBed.inject(SkipValidationService).set(true);
    paste();
    expect(queryText()).toContain('<attribute name="city" unknown="1" />');
    finish();
  }));
});
