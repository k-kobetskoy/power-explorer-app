import { TestBed, fakeAsync, flushMicrotasks, tick } from '@angular/core/testing';
import { FormControl } from '@angular/forms';
import { HlmDialogService } from '@spartan-ng/helm/dialog';
import { EditorTextService } from './editor-text.service';
import { provideQueryBuilderTesting } from './query-builder-test-providers';
import { UnparsedEditsService } from './unparsed-edits.service';
import { FakeDialogService, registerFakeEditor } from './unparsed-edits-testing';

describe('UnparsedEditsService', () => {
  const TREE_XML = '<fetch>\n  <entity name="account" />\n</fetch>';

  let service: UnparsedEditsService;
  let editorText: EditorTextService;
  let dialog: FakeDialogService;

  beforeEach(() => {
    dialog = new FakeDialogService();
    TestBed.configureTestingModule({ providers: [...provideQueryBuilderTesting(), { provide: HlmDialogService, useValue: dialog }] });
    service = TestBed.inject(UnparsedEditsService);
    editorText = TestBed.inject(EditorTextService);
    editorText.giveTreeText(TREE_XML);
    editorText.publish(TREE_XML);
  });

  it('puts a query that could not be read into the editor, with the cursor on the error (PER-348)', fakeAsync(() => {
    const { editor } = registerFakeEditor(service, editorText);

    service.showUnreadText('<fetch><filter></fetch>', 7);
    tick();

    expect(editorText.text).toBe('<fetch><filter></fetch>');
    expect(service.hasEdits).toBe(true);
    expect(editor.reveal).toHaveBeenCalledWith(7);
  }));

  describe('what counts as an edit', () => {
    it('is nothing without an editor: the text is empty before the first render and after the editor is closed', () => {
      editorText.publish('');
      expect(service.hasEdits).toBe(false);

      const { unregister } = registerFakeEditor(service, editorText);
      editorText.publish('<fetch />');
      expect(service.hasEdits).toBe(true);

      unregister();
      editorText.publish('');
      expect(service.hasEdits).toBe(false);
    });

    it('is any difference from the XML of the tree, formatting included', () => {
      registerFakeEditor(service, editorText);
      expect(service.hasEdits).toBe(false);

      editorText.publish(TREE_XML + ' ');
      expect(service.hasEdits).toBe(true);
    });

    it('is gone when the text is put back as it was', () => {
      registerFakeEditor(service, editorText);
      editorText.publish('<fetch />');
      expect(service.hasEdits).toBe(true);

      editorText.publish(TREE_XML);
      expect(service.hasEdits).toBe(false);
    });

    it('ignores the line break style: the editor shows \\n', () => {
      registerFakeEditor(service, editorText);
      editorText.giveTreeText('<fetch>\r\n</fetch>');
      editorText.publish('<fetch>\n</fetch>');

      expect(service.hasEdits).toBe(false);
    });

    it('is compared with the last XML of the tree: a new render makes the old text an edit', () => {
      registerFakeEditor(service, editorText);
      editorText.giveTreeText('<fetch top="1" />');

      expect(service.hasEdits).toBe(true);
    });

    it('is published as a stream for the mark at Parse', () => {
      const seen: boolean[] = [];
      service.hasEdits$.subscribe(value => seen.push(value));
      registerFakeEditor(service, editorText);

      editorText.publish('<fetch />');
      editorText.publish('<fetch  />');
      editorText.publish(TREE_XML);

      expect(seen).toEqual([false, true, false]);
    });
  });

  describe('run', () => {
    it('runs the action at once when nothing would be lost, and asks nothing', () => {
      registerFakeEditor(service, editorText);
      const action = vi.fn().mockName('action');

      service.run(action);

      expect(action).toHaveBeenCalledTimes(1);
      expect(dialog.questions).toEqual([]);
    });

    it('asks before the action when the editor has edits, and runs it after Discard', fakeAsync(() => {
      const { editor } = registerFakeEditor(service, editorText);
      editorText.publish('<fetch />');
      const action = vi.fn().mockName('action');

      service.run(action);
      expect(action).not.toHaveBeenCalled();
      expect(dialog.questions).toEqual([{ reason: 'change' }]);

      dialog.answer('discard');
      flushMicrotasks();

      expect(editor.showTree).toHaveBeenCalledTimes(1);
      expect(action).toHaveBeenCalledTimes(1);
      expect(service.hasEdits).toBe(false);
    }));

    it('leaves the text and the action alone after Cancel, and Esc or a click outside count as Cancel', fakeAsync(() => {
      const { editor } = registerFakeEditor(service, editorText);
      editorText.publish('<fetch />');
      const action = vi.fn().mockName('action');

      service.run(action);
      dialog.answer('cancel');
      flushMicrotasks();
      service.run(action);
      dialog.answer(undefined);
      flushMicrotasks();

      expect(action).not.toHaveBeenCalled();
      expect(editor.showTree).not.toHaveBeenCalled();
      expect(editor.parse).not.toHaveBeenCalled();
      expect(service.hasEdits).toBe(true);
    }));

    it('parses the edits after Parse and does not repeat the action: the tree is new', fakeAsync(() => {
      const { editor } = registerFakeEditor(service, editorText);
      editorText.publish('<fetch />');
      const action = vi.fn().mockName('action');
      let focused = 0;
      service.focusTree$.subscribe(() => focused++);

      service.run(action);
      dialog.answer('parse');
      flushMicrotasks();

      expect(editor.parse).toHaveBeenCalledExactlyOnceWith({ queryNotRun: false });
      expect(action).not.toHaveBeenCalled();
      expect(focused).toBe(1);
    }));

    it('shows the text of the error when Parse fails, and does nothing else', fakeAsync(() => {
      const { editor } = registerFakeEditor(service, editorText, { success: false, errors: ['Line 4: x'], errorPosition: 17 });
      editorText.publish('<fetch />');
      const action = vi.fn().mockName('action');
      let tabShown = 0;
      let focused = 0;
      service.showEditor$.subscribe(() => tabShown++);
      service.focusTree$.subscribe(() => focused++);

      service.run(action);
      dialog.answer('parse');
      flushMicrotasks();
      tick();

      expect(action).not.toHaveBeenCalled();
      expect(tabShown).toBe(1);
      expect(focused).toBe(0);
      expect(editor.reveal).toHaveBeenCalledExactlyOnceWith(17);
    }));

    it('asks once for the actions that come while the question is open, and runs them all after Discard', fakeAsync(() => {
      registerFakeEditor(service, editorText);
      editorText.publish('<fetch />');
      const order: string[] = [];

      service.run(() => order.push('first'));
      service.run(() => order.push('second'));
      expect(dialog.questions.length).toBe(1);

      dialog.answer('discard');
      flushMicrotasks();

      expect(order).toEqual(['first', 'second']);
    }));

    it('asks again for the next change after Cancel', fakeAsync(() => {
      registerFakeEditor(service, editorText);
      editorText.publish('<fetch />');

      service.run(() => undefined);
      dialog.answer('cancel');
      flushMicrotasks();
      service.run(() => undefined);

      expect(dialog.questions.length).toBe(2);
    }));
  });

  describe('resolve, for Execute', () => {
    it('says clean without a question when there are no edits', fakeAsync(() => {
      registerFakeEditor(service, editorText);
      let resolution!: string;

      void service.resolve('execute').then(value => resolution = value);
      flushMicrotasks();

      expect(resolution).toBe('clean');
      expect(dialog.questions).toEqual([]);
    }));

    it('asks about running the edited XML and reports each answer', fakeAsync(() => {
      const { editor } = registerFakeEditor(service, editorText);
      const answers: Record<string, string> = {};

      for (const choice of ['discard', 'cancel', 'parse'] as const) {
        editorText.publish('<fetch />');
        void service.resolve('execute').then(value => answers[choice] = value);
        dialog.answer(choice);
        flushMicrotasks();
      }

      expect(dialog.questions).toEqual([{ reason: 'execute' }, { reason: 'execute' }, { reason: 'execute' }]);
      expect(answers).toEqual({ discard: 'discarded', cancel: 'cancelled', parse: 'parsed' });
      expect(editor.parse).toHaveBeenCalledExactlyOnceWith({ queryNotRun: true });
    }));

    it('says failed when the edits do not parse', fakeAsync(() => {
      registerFakeEditor(service, editorText, { success: false, errors: ['x'] });
      editorText.publish('<fetch />');
      let resolution!: string;

      void service.resolve('execute').then(value => resolution = value);
      dialog.answer('parse');
      flushMicrotasks();
      tick();

      expect(resolution).toBe('failed');
    }));
  });

  describe('guarded controls', () => {
    let control: FormControl<string | null>;
    let emitted: (string | null)[];

    beforeEach(() => {
      registerFakeEditor(service, editorText);
      control = new FormControl('old');
      emitted = [];
      control.valueChanges.subscribe(value => emitted.push(value));
      service.guardControls(control);
    });

    it('pass the change through while the editor has no edits', () => {
      control.setValue('new');

      expect(control.value).toBe('new');
      expect(emitted).toEqual(['new']);
      expect(dialog.questions).toEqual([]);
    });

    it('keep the value and tell no subscriber until the question is answered', fakeAsync(() => {
      editorText.publish('<fetch />');

      control.setValue('new', { emitModelToViewChange: false });

      expect(control.value).toBe('old');
      expect(emitted).toEqual([]);
      expect(dialog.questions.length).toBe(1);
    }));

    it('write the view back, as the view is where the change came from', fakeAsync(() => {
      editorText.publish('<fetch />');
      const written: string[] = [];
      control.registerOnChange((value: string) => written.push(value));

      control.setValue('new', { emitModelToViewChange: false });

      expect(written).toEqual(['old']);
    }));

    it('set the new value once after Discard, with the subscribers told once', fakeAsync(() => {
      editorText.publish('<fetch />');
      const written: string[] = [];
      control.registerOnChange((value: string) => written.push(value));

      control.setValue('new', { emitModelToViewChange: false });
      dialog.answer('discard');
      flushMicrotasks();

      expect(control.value).toBe('new');
      expect(emitted).toEqual(['new']);
      expect(written).toEqual(['old', 'new']);
    }));

    it('keep the old value after Cancel and after Parse', fakeAsync(() => {
      editorText.publish('<fetch />');

      control.setValue('first');
      dialog.answer('cancel');
      flushMicrotasks();
      control.setValue('second');
      dialog.answer('parse');
      flushMicrotasks();

      expect(control.value).toBe('old');
      expect(emitted).toEqual([]);
    }));

    it('do not ask about the same value, as when a select picks what it has', () => {
      editorText.publish('<fetch />');

      control.setValue('old');

      expect(dialog.questions).toEqual([]);
    });

    it('do not ask when the form only follows the node (no event)', () => {
      editorText.publish('<fetch />');

      control.setValue('followed', { emitEvent: false });

      expect(control.value).toBe('followed');
      expect(dialog.questions).toEqual([]);
    });

    it('ask once for several changes before the answer, and apply the last value after Discard', fakeAsync(() => {
      editorText.publish('<fetch />');

      control.setValue('a');
      control.setValue('ab');
      expect(dialog.questions.length).toBe(1);

      dialog.answer('discard');
      flushMicrotasks();

      expect(control.value).toBe('ab');
    }));

    it('let a subscriber change other guarded controls while the answered change is applied', fakeAsync(() => {
      const other = new FormControl(false);
      service.guardControls(other);
      control.valueChanges.subscribe(() => other.setValue(true));
      editorText.publish('<fetch />');

      control.setValue('new');
      dialog.answer('discard');
      flushMicrotasks();

      expect(other.value).toBe(true);
      expect(dialog.questions.length).toBe(1);
    }));

    it('tell whenAsked what is held back', fakeAsync(() => {
      const held: unknown[] = [];
      const guarded = new FormControl('x');
      service.guardControl(guarded, value => held.push(value));
      editorText.publish('<fetch />');

      guarded.setValue('y');

      expect(held).toEqual(['y']);
    }));
  });
});
