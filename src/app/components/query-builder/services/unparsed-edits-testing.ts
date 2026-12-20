import { Subject } from 'rxjs';
import { EditorTextService } from './editor-text.service';
import { NodeTreeService } from './node-tree.service';
import { EditorHandle, UnparsedEditsChoice, UnparsedEditsService } from './unparsed-edits.service';
import { XmlParseResult } from './xml-parsing-services/xml-parse.service';

/** Stands in for the dialog: records the questions and lets the test answer them. Like the real one, it gives the focus back to the element that had it. */
export class FakeDialogService {
  readonly questions: { reason: string }[] = [];
  private readonly answers: Subject<UnparsedEditsChoice | undefined>[] = [];
  private readonly focusBack: (Element | null)[] = [];

  open(_component: unknown, options: { context: { reason: string } }) {
    const closed$ = new Subject<UnparsedEditsChoice | undefined>();
    this.questions.push(options.context);
    this.answers.push(closed$);
    this.focusBack.push(document.activeElement);
    return { closed$ };
  }

  answer(choice: UnparsedEditsChoice | undefined): void {
    this.answers[this.answers.length - 1].next(choice);
    const previous = this.focusBack[this.focusBack.length - 1];
    if (previous instanceof HTMLElement && previous.isConnected) {
      previous.focus();
    }
  }
}

/** The editor as the service sees it, with the text it shows kept in EditorTextService. */
export function registerFakeEditor(service: UnparsedEditsService, editorText: EditorTextService, nodeTree: NodeTreeService, parseResult: XmlParseResult = { success: true, errors: [] }) {
  const editor = {
    parse: jasmine.createSpy('parse').and.callFake(() => parseResult),
    showTree: jasmine.createSpy('showTree').and.callFake(() => editorText.publish(nodeTree.xmlRequest$.value)),
    reveal: jasmine.createSpy('reveal')
  } satisfies EditorHandle;
  const unregister = service.registerEditor(editor);
  return { editor, unregister };
}
