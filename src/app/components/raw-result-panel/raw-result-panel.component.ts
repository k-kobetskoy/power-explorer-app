import { Component, Input, OnInit, OnDestroy, ViewChild, ElementRef, ChangeDetectionStrategy, ChangeDetectorRef, ViewEncapsulation, AfterViewInit, inject } from '@angular/core';

import { EditorView, keymap, lineNumbers, highlightActiveLineGutter, highlightSpecialChars, drawSelection, dropCursor, rectangularSelection, crosshairCursor, highlightActiveLine } from '@codemirror/view';
import { ChangeSpec, Compartment, EditorState, Extension, Transaction } from '@codemirror/state';
import { oneDark } from '@codemirror/theme-one-dark';
import { basicSetup, minimalSetup } from 'codemirror';
import { lintGutter } from '@codemirror/lint';
import { history, historyKeymap, defaultKeymap } from '@codemirror/commands';
import { json } from '@codemirror/lang-json';
import { BehaviorSubject, Subscription } from 'rxjs';
import { searchKeymap, searchPanelOpen, highlightSelectionMatches } from "@codemirror/search";
import { autocompletion, completionKeymap, closeBrackets } from "@codemirror/autocomplete";
import { syntaxHighlighting, defaultHighlightStyle, indentOnInput, bracketMatching, foldGutter } from "@codemirror/language";
import { LiveAnnouncer } from '@angular/cdk/a11y';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideChevronLeft, lucideChevronRight } from '@ng-icons/lucide';
import { powerExplorerThemeFor } from '../query-builder/code-editor/code-editor.theme';
import { ThemeService } from 'src/app/services/theme.service';
import { TabActivity } from '../../tabs/tab-activity';
import { SEARCH_COVERS_PART, partAnnouncement, partLabel } from '../query-builder/result-table/result-messages';
import { JsonText, RawJsonPages, RowRange } from './raw-json-pages';

/** What the panel is asked to show */
export interface RawContent {
  json: unknown;
  /** `moreRows`: the whole answer shown before, with rows added at its end */
  kind: 'answer' | 'moreRows' | 'selection';
}

@Component({
    selector: 'app-raw-result-panel',
    templateUrl: './raw-result-panel.component.html',
    styleUrls: ['./raw-result-panel.component.css'],
    imports: [HlmButtonImports, NgIcon],
    providers: [provideIcons({ lucideChevronLeft, lucideChevronRight })],
    encapsulation: ViewEncapsulation.None,
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class RawResultPanelComponent implements OnInit, AfterViewInit, OnDestroy {
  @ViewChild('myeditor') myEditor: ElementRef;
  @ViewChild('partsStrip') private partsStrip?: ElementRef<HTMLElement>;
  editorView: EditorView;

  // Use a standard input property with BehaviorSubject
  @Input() dataSource: BehaviorSubject<RawContent | null>;
  private subscription: Subscription;
  // Holds the light or dark theme so it can be swapped without recreating the editor
  private themeCompartment = new Compartment();
  private themeSubscription: Subscription;

  readonly searchNote = SEARCH_COVERS_PART;
  /** The rows in the editor, null while the whole result is in it */
  range: RowRange | null = null;
  label: ReturnType<typeof partLabel> | null = null;
  searchOpen = false;

  /** A field, so that a test can split without hundreds of megabytes of rows */
  private pages = new RawJsonPages();
  private content: RawContent | null = null;
  /** The text that waits for the editor; it is not kept afterwards, as it can be hundreds of megabytes */
  private firstText = '';
  /** The lengths of the parts of the text in the editor */
  private headLength = 0;
  private rowsLength = 0;

  private readonly announcer = inject(LiveAnnouncer);
  private readonly tab = inject(TabActivity);
  private readonly changeDetector = inject(ChangeDetectorRef);

  constructor(private themeService: ThemeService) {}

  // The first content comes at once: before the view is checked, so that the strip over the editor is drawn
  ngOnInit(): void {
    this.subscription = this.dataSource?.subscribe(content => this.receive(content));
  }

  ngAfterViewInit(): void {
    this.initializeCodeMirror();
  }

  ngOnDestroy(): void {
    // Clean up subscription
    if (this.subscription) {
      this.subscription.unsubscribe();
    }
    this.themeSubscription?.unsubscribe();
    this.editorView?.destroy();
  }

  initializeCodeMirror() {
    // Custom setup based on code-editor component
    const customSetup = [
      lineNumbers(),
      highlightActiveLineGutter(),
      highlightSpecialChars(),
      history(),
      drawSelection(),
      dropCursor(),
      EditorState.allowMultipleSelections.of(true),
      EditorState.readOnly.of(true),
      indentOnInput(),
      syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
      bracketMatching(),
      closeBrackets(),
      autocompletion(),
      rectangularSelection(),
      crosshairCursor(),
      highlightActiveLine(),
      highlightSelectionMatches(),
      foldGutter(),
      keymap.of([
        ...defaultKeymap,
        ...searchKeymap,
        ...historyKeymap,
        ...completionKeymap
      ])
    ];

    const editorExtensions: Extension = [
      customSetup,
      json(),
      this.themeCompartment.of(powerExplorerThemeFor('dark')),
      lintGutter({ hoverTime: 100 }),
      EditorView.updateListener.of(update => this.followSearch(update.state))
    ];

    const initialState = EditorState.create({
      doc: this.firstText,
      extensions: editorExtensions
    });

    this.editorView = new EditorView({
      state: initialState,
      parent: this.myEditor.nativeElement
    });
    this.firstText = '';

    this.themeSubscription = this.themeService.resolvedTheme$.subscribe(theme => {
      this.editorView.dispatch({
        effects: this.themeCompartment.reconfigure(powerExplorerThemeFor(theme))
      });
    });
  }

  showPrevious(): void {
    if (this.range && this.range.first > 1) {
      this.turnTo(this.pages.previous());
    }
  }

  showNext(): void {
    if (this.range && this.range.last < this.range.total) {
      this.turnTo(this.pages.next());
    }
  }

  private turnTo(text: JsonText): void {
    this.write(text, false);
    const { first, last, total } = this.range!;
    this.announce(partAnnouncement(first, last, total, this.content?.kind === 'selection'));
  }

  private receive(content: RawContent | null): void {
    // null: the query was stopped, the answer of an earlier one must not stay
    const data = content?.json ?? null;
    // the same data once more, as when the table drops a selection after it gave the new rows
    if (data === (this.content?.json ?? null)) return;

    const grows = content?.kind === 'moreRows' && this.content?.kind !== 'selection';
    this.content = content;
    this.write(grows ? this.pages.grow(data) : this.pages.open(data), grows);
  }

  /** `keepPlace`: rows were only added. The cursor and the scroll position stay if the rows on screen do */
  private write(text: JsonText, keepPlace: boolean): void {
    const range = this.pages.range;
    const strip = this.partsStrip?.nativeElement;
    // the strip goes away with the button that has the focus
    if (!range && strip?.contains(strip.ownerDocument.activeElement)) {
      this.editorView.focus();
    }

    this.range = range;
    this.label = range && partLabel(range.first, range.last, range.total, this.content?.kind === 'selection');
    if (this.editorView) {
      this.replaceText(text, keepPlace);
    } else {
      this.firstText = text.head + text.rows + text.tail;
    }
    this.headLength = text.head.length;
    this.rowsLength = text.rows.length;
    this.changeDetector.markForCheck();
  }

  private replaceText({ head, rows, tail }: JsonText, keepPlace: boolean): void {
    const length = this.editorView.state.doc.length;
    // the rows on screen stay where they are when only the text around them changes
    const rowsStay = keepPlace && this.rowsLength > 0 && rows.length >= this.rowsLength;
    const changes: ChangeSpec = rowsStay
      ? [
        { from: 0, to: this.headLength, insert: head },
        { from: this.headLength + this.rowsLength, to: length, insert: rows.slice(this.rowsLength) + tail }
      ]
      : { from: 0, to: length, insert: head + rows + tail };

    this.editorView.dispatch({
      changes,
      selection: rowsStay ? undefined : { anchor: 0 },
      // the text cannot be edited: a history would only keep every part that was shown
      annotations: Transaction.addToHistory.of(false)
    });

    if (!rowsStay) {
      this.editorView.scrollDOM.scrollTop = 0;
      this.editorView.scrollDOM.scrollLeft = 0;
    }
  }

  private followSearch(state: EditorState): void {
    const open = searchPanelOpen(state);
    if (open === this.searchOpen) return;

    this.searchOpen = open;
    if (open && this.range) {
      this.announce(SEARCH_COVERS_PART);
    }
    this.changeDetector.markForCheck();
  }

  private announce(message: string): void {
    if (this.tab.active) {
      void this.announcer.announce(message, 'polite');
    }
  }
}
