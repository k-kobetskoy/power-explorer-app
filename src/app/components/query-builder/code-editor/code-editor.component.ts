import { NodeTreeService } from '../services/node-tree.service';
import { LinterProviderService, skipValidationChanged } from '../services/xml-parsing-services/linter-provider.service';
import { AfterViewInit, ChangeDetectionStrategy, Component, ElementRef, OnDestroy, OnInit, ViewChild, ViewEncapsulation, inject } from '@angular/core';
import { AsyncPipe } from '@angular/common';
import { Observable, Subscription } from 'rxjs';
import { QueryRenderService } from '../services/query-render.service';

import { xml } from "@codemirror/lang-xml";
import { Compartment, EditorState, Extension, Transaction } from '@codemirror/state';
import { KeyBinding, keymap, EditorView, ViewPlugin, lineNumbers, highlightActiveLineGutter, highlightSpecialChars, drawSelection, dropCursor, rectangularSelection, crosshairCursor, highlightActiveLine } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab, redo, redoDepth, undo, undoDepth } from '@codemirror/commands';
import { forceLinting, lintGutter } from "@codemirror/lint"
import { defaultHighlightStyle, syntaxHighlighting, indentOnInput, bracketMatching } from "@codemirror/language";
import { closeBrackets } from "@codemirror/autocomplete";
import { searchKeymap, highlightSelectionMatches } from "@codemirror/search";
import { autocompletion, completionKeymap } from "@codemirror/autocomplete";

import { NgIcon } from '@ng-icons/core';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { HlmTooltip } from '@spartan-ng/helm/tooltip';
import { XmlParseResult, XmlParseService } from '../services/xml-parsing-services/xml-parse.service';
import { UnparsedEditsService, inEditorForm } from '../services/unparsed-edits.service';
import { NODE_TYPES } from '../models/node-types';
import { SkipValidationService } from '../services/skip-validation.service';
import { EditorTextService } from '../services/editor-text.service';
import { createAttributeValueCompletion } from './attribute-value-completion';
import { EditorMetadataNames } from './editor-metadata-names';
import { EntityEntityService } from '../services/entity-services/entity-entity.service';
import { AttributeEntityService } from '../services/entity-services/attribute-entity.service';


// Import theme configuration from dedicated file
import { powerExplorerThemeFor, foldGutterStyle, customFoldGutter } from './code-editor.theme';
import { ThemeService } from 'src/app/services/theme.service';
import { PaneIndicatorComponent } from '../pane-indicator/pane-indicator.component';
import { ShortcutDispatcherService } from '../services/shortcuts/shortcut-dispatcher.service';
import { SHORTCUT_TABLE, codeMirrorKey } from '../services/shortcuts/shortcut-table';

type XmlElementSpecs = NonNullable<NonNullable<Parameters<typeof xml>[0]>['elements']>;

/**
 * What the editor completes in FetchXML: `fetch` is the top element, children and attributes come from the node type
 * registry (the element text of a value node is not an attribute).
 */
export function fetchXmlElementSpecs(): XmlElementSpecs {
  return Object.values(NODE_TYPES).map(nodeType => ({
    name: nodeType.tag,
    top: nodeType.tag === 'fetch',
    children: nodeType.children,
    attributes: nodeType.attributes.filter(attribute => !attribute.text).map(attribute => attribute.name)
  }));
}

@Component({
    imports: [
    AsyncPipe,
    NgIcon,
    HlmButtonImports,
    HlmTooltip,
    PaneIndicatorComponent
],
    selector: 'app-code-editor',
    templateUrl: './code-editor.component.html',
    styleUrls: ['./code-editor.component.css'],
    encapsulation: ViewEncapsulation.None,
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class CodeEditorComponent implements OnInit, AfterViewInit, OnDestroy {
  @ViewChild('myeditor') myEditor: ElementRef;
  @ViewChild('editorContainer') editorContainer: ElementRef<HTMLElement>;

  xmlRequest$: Observable<string>;
  private editorView: EditorView;
  // Holds the light or dark theme so it can be swapped without recreating the editor
  private themeCompartment = new Compartment();
  private themeSubscription: Subscription;
  private skipValidationSubscription: Subscription;
  private xmlRequestSubscription: Subscription;
  // The undo history lives in a compartment so a render from the tree can drop it
  private historyCompartment = new Compartment();
  private readonly editorText = inject(EditorTextService);
  private readonly unparsedEdits = inject(UnparsedEditsService);
  private readonly shortcuts = inject(ShortcutDispatcherService);
  private unregisterEditor: () => void;
  /** The text the tree rendered last. The editor text that differs from it holds edits the tree does not have. */
  private shownXml = '';
  /** Set while a Parse or a discard replaces the edits, which a render from the tree must not do otherwise. */
  private replacingEdits = false;
  readonly hasUnparsedEdits$ = this.unparsedEdits.hasEdits$;
  private readonly metadataNames = new EditorMetadataNames(inject(EntityEntityService), inject(AttributeEntityService));

  // Publishes the gutter width and the horizontal scrollbar height so the floating Parse button
  // stays right of the line numbers and above the scrollbar
  private gutterWidthWatcher = ViewPlugin.define(view => {
    const sync = () => view.requestMeasure({
      key: 'pe-parse-button-position',
      read: v => ({
        gutter: v.dom.querySelector<HTMLElement>('.cm-gutters')?.offsetWidth ?? 0,
        scrollbar: v.scrollDOM.offsetHeight - v.scrollDOM.clientHeight,
        scrollbarWidth: v.scrollDOM.offsetWidth - v.scrollDOM.clientWidth
      }),
      write: ({ gutter, scrollbar, scrollbarWidth }) => {
        const style = this.editorContainer.nativeElement.style;
        style.setProperty('--editor-scrollbar-width', `${scrollbarWidth}px`);
        style.setProperty('--editor-gutter-width', `${gutter}px`);
        style.setProperty('--editor-scrollbar-height', `${scrollbar}px`);
      }
    });
    sync();
    return { update: update => { if (update.docChanged || update.geometryChanged) sync(); } };
  });

  constructor(
    private nodeTreeProcessor: NodeTreeService,
    private linterProviderService: LinterProviderService,
    private queryRendererService: QueryRenderService,
    private xmlParseService: XmlParseService,
    private skipValidation: SkipValidationService,
    private themeService: ThemeService
  ) { }

  ngOnInit() {
    this.queryRendererService.renderXmlRequest();
    this.xmlRequest$ = this.nodeTreeProcessor.xmlRequest$;
  }

  ngAfterViewInit(): void {
    this.initializeCodeMirror();    
  }

  initializeCodeMirror() {
    // Custom setup without the default fold gutter
    const customBasicSetup = [
      lineNumbers(),
      highlightActiveLineGutter(),
      highlightSpecialChars(),
      this.historyCompartment.of(history()),
      drawSelection(),
      dropCursor(),
      EditorState.allowMultipleSelections.of(true),
      indentOnInput(),
      syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
      bracketMatching(),
      closeBrackets(),
      autocompletion(),
      rectangularSelection(),
      crosshairCursor(),
      highlightActiveLine(),
      highlightSelectionMatches(),
      keymap.of([
        ...this.builderHistoryKeymap(),
        ...defaultKeymap,
        ...searchKeymap,
        ...historyKeymap,
        ...completionKeymap,
        indentWithTab
      ])
    ];

    const linter = this.linterProviderService.getLinter();

    const fetchXml = xml({ elements: fetchXmlElementSpecs() });

    const editorExtensions: Extension = [
      customBasicSetup,
      fetchXml,
      fetchXml.language.data.of({ autocomplete: createAttributeValueCompletion(this.metadataNames) }),
      this.themeCompartment.of(powerExplorerThemeFor('dark')),
      foldGutterStyle,
      customFoldGutter,
      linter,
      lintGutter({ hoverTime: 100 }),
      this.gutterWidthWatcher,
      EditorView.contentAttributes.of({ 'aria-description': 'Tab indents. To leave the editor, press Esc, then Tab.' }),
      EditorView.updateListener.of(update => {
        if (update.docChanged) this.editorText.publish(update.state.doc.toString());
      })];

    const initialState = EditorState.create({
      doc: '',
      extensions: editorExtensions
    });

    this.editorView = new EditorView({
      state: initialState,
      parent: this.myEditor.nativeElement
    });

    this.themeSubscription = this.themeService.resolvedTheme$.subscribe(theme => {
      this.editorView.dispatch({
        effects: this.themeCompartment.reconfigure(powerExplorerThemeFor(theme))
      });
    });

    // The linter reads the switch when it runs: tell it to run again when the switch changes
    this.skipValidationSubscription = this.skipValidation.changes$.subscribe(skip => {
      this.editorView.dispatch({ effects: skipValidationChanged.of(skip) });
      forceLinting(this.editorView);
    });

    this.xmlRequestSubscription = this.xmlRequest$.subscribe(xml => this.renderFromTree(xml));

    this.unregisterEditor = this.unparsedEdits.registerEditor({
      parse: options => this.parse(options),
      showTree: () => this.runReplacingEdits(() => this.queryRendererService.renderXmlRequest()),
      reveal: position => this.reveal(position)
    });
  }

  /**
   * The editor undoes its own text first. When it has nothing left to undo, the key goes to the builder history,
   * which is what the user means after a change in the tree: the editor history is dropped on every render.
   * The keys come from the shortcut table.
   */
  private builderHistoryKeymap(): KeyBinding[] {
    const own = { 'undo-in-editor': { command: undo, depth: undoDepth }, 'redo-in-editor': { command: redo, depth: redoDepth } };
    return SHORTCUT_TABLE.filter(row => row.pane === 'editor').flatMap(row => row.keys.map((keys): KeyBinding => ({
      key: codeMirrorKey(keys),
      preventDefault: true,
      run: view => {
        const { command, depth } = own[row.id];
        return depth(view.state) > 0 ? command(view) : this.shortcuts.runFromEditor(row.id);
      }
    })));
  }

  /**
   * Shows the text the tree rendered. The same text changes nothing; otherwise only the part that differs is
   * replaced, so the selection and the scroll position stay. The undo history is dropped: its steps would apply
   * to text that is no longer there. Edits the tree does not have stay, unless a Parse or a discard replaces them.
   */
  private renderFromTree(text: string) {
    const current = this.editorView.state.doc.toString();
    const hadEdits = current !== inEditorForm(this.shownXml);
    this.shownXml = text;

    if (current === text || (hadEdits && !this.replacingEdits)) {
      return;
    }
    let start = 0;
    const maxStart = Math.min(current.length, text.length);
    while (start < maxStart && current.charCodeAt(start) === text.charCodeAt(start)) start++;
    let endCurrent = current.length;
    let endText = text.length;
    while (endCurrent > start && endText > start && current.charCodeAt(endCurrent - 1) === text.charCodeAt(endText - 1)) {
      endCurrent--;
      endText--;
    }
    this.editorView.dispatch({
      changes: { from: start, to: endCurrent, insert: text.slice(start, endText) },
      annotations: Transaction.addToHistory.of(false),
      effects: this.historyCompartment.reconfigure([])
    });
    this.editorView.dispatch({ effects: this.historyCompartment.reconfigure(history()) });
  }

  ngOnDestroy(): void {
    this.themeSubscription?.unsubscribe();
    this.skipValidationSubscription?.unsubscribe();
    this.xmlRequestSubscription?.unsubscribe();
    this.unregisterEditor?.();
    this.metadataNames.dispose();
    this.editorView?.destroy();
    this.editorText.publish('');
  }

  // Method to handle the Parse XML button click
  parseXml() {
    if (this.editorView) {
      this.parse({ queryNotRun: false });
    }
  }

  private parse(options: { queryNotRun: boolean }): XmlParseResult {
    return this.runReplacingEdits(() => this.xmlParseService.parseXmlManually(this.editorView, options));
  }

  private runReplacingEdits<T>(action: () => T): T {
    this.replacingEdits = true;
    try {
      return action();
    } finally {
      this.replacingEdits = false;
    }
  }

  private reveal(position: number) {
    const anchor = Math.min(Math.max(position, 0), this.editorView.state.doc.length);
    this.editorView.dispatch({ selection: { anchor }, scrollIntoView: true });
    this.editorView.focus();
  }
}
