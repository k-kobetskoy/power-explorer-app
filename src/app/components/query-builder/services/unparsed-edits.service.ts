import { Injectable, inject } from '@angular/core';
import { AbstractControl } from '@angular/forms';
import { BehaviorSubject, Observable, Subject, combineLatest } from 'rxjs';
import { distinctUntilChanged, map } from 'rxjs/operators';
import { HlmDialogService } from '@spartan-ng/helm/dialog';
import { TabAttention } from '../../../tabs/tab-attention';
import { EditorTextService } from './editor-text.service';
import { XmlParseResult } from './xml-parsing-services/xml-parse.service';
import { RETURN_FOCUS, focusKeepingListClosed } from '../control-panel/query-forms/helpers/clear-field';
import { UnparsedEditsDialogComponent, UnparsedEditsDialogData } from '../unparsed-edits-dialog/unparsed-edits-dialog.component';

/** What the dialog asks for: Execute runs the editor text or the tree, any other change would replace the text. */
export type UnparsedEditsReason = 'execute' | 'change';

export type UnparsedEditsChoice = 'cancel' | 'discard' | 'parse';

/**
 * How `resolve` ended:
 * clean: there were no unparsed edits, nothing was asked
 * discarded: the editor shows the tree again
 * parsed: the tree is the editor text now
 * failed: the text could not be parsed, nothing changed
 * cancelled: the user left everything as it was
 */
export type UnparsedEditsResolution = 'clean' | 'discarded' | 'parsed' | 'failed' | 'cancelled';

/** What the code editor offers while it is on the page. */
export interface EditorHandle {
  /** Replaces the query with the editor text. `queryNotRun` words the error for Execute. */
  parse(options: { queryNotRun: boolean }): XmlParseResult;
  /** Shows the text of the tree in the editor, dropping the edits. */
  showTree(): void;
  /** Puts this text into the editor, as if the user wrote it. */
  showText(text: string): void;
  /** Puts the cursor on the text position and scrolls to it. */
  reveal(position: number): void;
}

interface SetValueOptions {
  emitEvent?: boolean;
  emitModelToViewChange?: boolean;
  emitViewToModelChange?: boolean;
  onlySelf?: boolean;
}

/** The editor normalizes line breaks; the text of the tree is brought to the same form before they are compared. */
export function inEditorForm(text: string): string {
  return (text ?? '').replace(/\r\n?/g, '\n');
}

/**
 * Knows whether the editor holds text that is not in the query tree, and asks the user before anything would
 * replace that text. The tree is the source of truth: the text is lost only after an explicit answer.
 */
@Injectable()
export class UnparsedEditsService {
  private readonly editorText = inject(EditorTextService);
  private readonly dialog = inject(HlmDialogService);
  private readonly attention = inject(TabAttention);

  private readonly editor$ = new BehaviorSubject<EditorHandle | null>(null);

  /** Whether the editor text differs from the last XML of the tree. False while there is no editor to compare. */
  readonly hasEdits$: Observable<boolean> = combineLatest([this.editorText.text$, this.editorText.treeText$, this.editor$]).pipe(
    map(() => this.hasEdits),
    distinctUntilChanged()
  );

  /** Asks the tree panel to take the focus: the form it had is gone after a Parse. */
  readonly focusTree$ = new Subject<void>();

  /** Asks the page to show the Xml tab: a query was opened there. */
  readonly showXmlTab$ = new Subject<void>();

  /** Asks the page to show the editor, with nothing over it: the text to look at is there. */
  readonly showEditor$ = new Subject<void>();

  /** A question is about to open: a list that is open over the form has to close. */
  readonly questionOpened$ = new Subject<void>();

  /** The action runs only after a choice: no second question comes while one is open, its action waits too. */
  private questionOpen = false;
  private waiting: (() => void)[] = [];
  /** The input of a clear button that started the question: after "Discard edits" it gets the focus, the button is gone. */
  private returnFocusTo: HTMLElement | null = null;
  /** The actions that run after the answer are not asked about again. */
  private running = 0;
  private held: Event | undefined;

  /** The event that was handled when the action that runs now was held back for the answer. */
  get heldEvent(): Event | undefined {
    return this.held;
  }

  get asking(): boolean {
    return this.questionOpen;
  }

  get hasEdits(): boolean {
    return !!this.editor$.value && inEditorForm(this.editorText.text) !== inEditorForm(this.editorText.treeText);
  }

  /** The editor registers itself once it shows the tree, and leaves when it is destroyed. */
  registerEditor(handle: EditorHandle): () => void {
    this.editor$.next(handle);
    return () => {
      if (this.editor$.value === handle) {
        this.editor$.next(null);
      }
    };
  }

  /**
   * Runs the action now when nothing would be lost. Otherwise asks first: after "Discard edits" the action runs,
   * after "Parse edits" it does not (the tree is new and the node it was meant for is gone), after "Cancel" nothing happens.
   */
  run(action: () => void): void {
    if (this.running > 0 || !this.hasEdits) {
      action();
      return;
    }

    const event = window.event;
    this.waiting.push(() => {
      this.held = event;
      try {
        action();
      } finally {
        this.held = undefined;
      }
    });

    if (this.questionOpen) {
      return;
    }

    void this.resolve('change').then(resolution => {
      const actions = this.waiting.splice(0);

      if (resolution === 'discarded') {
        this.running++;
        try {
          actions.forEach(queued => queued());
        } finally {
          this.running--;
        }
        this.restoreFocus();
      }
    });
  }

  /** Asks and carries out the choice; the caller decides what follows. */
  async resolve(reason: UnparsedEditsReason): Promise<UnparsedEditsResolution> {
    const editor = this.editor$.value;

    if (!editor || !this.hasEdits) {
      return 'clean';
    }

    this.questionOpen = true;
    try {
      const choice = await this.ask(reason);

      if (choice === 'discard') {
        editor.showTree();
        return 'discarded';
      }

      if (choice === 'cancel') {
        return 'cancelled';
      }

      return this.parse(editor, reason);
    } finally {
      this.questionOpen = false;
    }
  }

  /** Parse asked for outside the editor: the focus stays with the one who asked. False when the text could not be parsed. */
  parseEdits(): boolean {
    const editor = this.editor$.value;
    return !!editor && this.parse(editor, 'view') === 'parsed';
  }

  /** Puts a query that could not be read into the editor, with the cursor on the position of the error. */
  showUnreadText(text: string, position: number): void {
    const editor = this.editor$.value;
    this.showEditor$.next();
    editor?.showText(text);
    // eslint-disable-next-line no-restricted-globals -- the Xml tab appears after the next change detection
    setTimeout(() => editor?.reveal(position));
  }

  private restoreFocus(): void {
    const input = this.returnFocusTo;
    // eslint-disable-next-line no-restricted-globals -- waits for the drawing and for the focus the dialog gives back
    setTimeout(() => {
      if (input?.isConnected) {
        focusKeepingListClosed(input);
      }
    });
  }

  private parse(editor: EditorHandle, reason: UnparsedEditsReason | 'view'): UnparsedEditsResolution {
    const result = editor.parse({ queryNotRun: reason === 'execute' });

    if (!result.success) {
      this.showEditor$.next();
      // eslint-disable-next-line no-restricted-globals -- the Xml tab appears after the next change detection
      setTimeout(() => editor.reveal(result.errorPosition ?? 0));
      return 'failed';
    }

    if (reason === 'change') {
      this.focusTree$.next();
    }

    return 'parsed';
  }

  private ask(reason: UnparsedEditsReason): Promise<UnparsedEditsChoice> {
    return new Promise(resolve => this.attention.hold({ kind: 'waits', reason: 'Waiting for your answer' }, () => {
      this.returnFocusTo = document.querySelector<HTMLElement>(`[${RETURN_FOCUS}]`);
      this.questionOpened$.next();

      const dialogRef = this.dialog.open<UnparsedEditsChoice | undefined, UnparsedEditsDialogData>(UnparsedEditsDialogComponent, {
        context: { reason },
        role: 'alertdialog',
        showCloseButton: false,
        contentClass: 'sm:max-w-[460px]',
        autoFocus: '[data-autofocus]'
      });

      dialogRef.closed$.subscribe(choice => resolve(choice ?? 'cancel'));
      return dialogRef.closed$;
    }));
  }

  /**
   * Holds the user's changes of the controls back until the question is answered. The control keeps the value
   * of the node and shows it again; after "Discard edits" the new value is set once, as if the question was not
   * there. Changes that do not notify (`emitEvent: false`) are the form following the node: they pass.
   * Standing in `setValue` puts the check before every subscriber of `valueChanges`.
   */
  guardControls(...controls: AbstractControl[]): void {
    controls.forEach(control => this.guardControl(control));
  }

  /** `whenAsked` sees the value that is held back, at the moment the user changes it. */
  guardControl(control: AbstractControl, whenAsked?: (value: unknown) => void): void {
    const setValue = control.setValue.bind(control) as (value: unknown, options?: SetValueOptions) => void;

    control.setValue = (value: unknown, options: SetValueOptions = {}) => {
      if (options.emitEvent === false || this.running > 0 || value === control.value || !this.hasEdits) {
        setValue(value, options);
        return;
      }

      whenAsked?.(value);
      setValue(control.value, { emitEvent: false });
      this.run(() => setValue(value, { ...options, emitModelToViewChange: true }));
    };
  }
}
