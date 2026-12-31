import { LinterProviderService, skipValidationChanged } from '../services/xml-parsing-services/linter-provider.service';
import {
  AfterViewInit, ChangeDetectionStrategy, ChangeDetectorRef, Component, ElementRef, EventEmitter, Input, OnDestroy, Output,
  ViewChild, ViewEncapsulation, inject
} from '@angular/core';
import { AsyncPipe } from '@angular/common';
import { LiveAnnouncer } from '@angular/cdk/a11y';
import { Subject, Subscription, asapScheduler, map, merge, observeOn, skip, tap } from 'rxjs';
import { BuilderState } from '../core/command';
import { RenderedTree, render } from '../core/render';
import { NodeSpan } from '../models/rendered-xml';
import { QueryStore } from '../store/query-store';

import { xml } from "@codemirror/lang-xml";
import { Compartment, EditorState, Extension, Transaction } from '@codemirror/state';
import { KeyBinding, keymap, EditorView, ViewPlugin, lineNumbers, highlightActiveLineGutter, highlightSpecialChars, drawSelection, dropCursor, rectangularSelection, crosshairCursor, highlightActiveLine } from '@codemirror/view';
import { history, redo, redoDepth, undo, undoDepth } from '@codemirror/commands';
import { forceLinting, lintGutter } from "@codemirror/lint"
import { defaultHighlightStyle, syntaxHighlighting, indentOnInput, bracketMatching } from "@codemirror/language";
import { closeBrackets } from "@codemirror/autocomplete";
import { highlightSelectionMatches } from "@codemirror/search";
import { autocompletion } from "@codemirror/autocomplete";

import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideCheck, lucideCopy, lucideLink } from '@ng-icons/lucide';
import { NotificationService } from 'src/app/services/notification.service';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { HlmTooltip } from '@spartan-ng/helm/tooltip';
import { XmlParseResult, XmlParseService } from '../services/xml-parsing-services/xml-parse.service';
import { UnparsedEditsService, inEditorForm } from '../services/unparsed-edits.service';
import { NODE_TYPES } from '../models/node-types';
import { SkipValidationService } from '../services/skip-validation.service';
import { EditorTextService } from '../services/editor-text.service';
import { LIST_FILTER_COMPLETION, createAttributeValueCompletion } from './attribute-value-completion';
import { EditorNameFilter } from './editor-name-filter';
import { isLineVisible, nodeHighlight, nodeHighlightField, nodeViewPosition, setNodeHighlight } from './node-highlight';
import { EditorMetadataNames } from './editor-metadata-names';
import { EntityEntityService } from '../services/entity-services/entity-entity.service';
import { AttributeEntityService } from '../services/entity-services/attribute-entity.service';
import { ListFilterDialogService } from '../list-filter/list-filter-dialog.service';
import { ListFilterService } from '../services/list-filter.service';


// Import theme configuration from dedicated file
import { powerExplorerThemeFor, foldGutterStyle, customFoldGutter } from './code-editor.theme';
import { ThemeService } from 'src/app/services/theme.service';
import { PaneIndicatorComponent } from '../pane-indicator/pane-indicator.component';
import { ShortcutDispatcherService } from '../services/shortcuts/shortcut-dispatcher.service';
import { SHORTCUT_TABLE, codeMirrorKey, tooltipWithKeys } from '../services/shortcuts/shortcut-table';
import { EDITOR_KEYMAP } from '../services/shortcuts/editor-keymap';
import { ShortcutKeysService } from '../services/shortcuts/shortcut-keys.service';
import { QueryActionsService } from '../services/shortcuts/query-actions.service';
import { BuilderCommandsService } from '../services/builder-commands.service';
import { focusKeepingListClosed } from '../control-panel/query-forms/helpers/clear-field';

/** The Parse button floats over the bottom of the editor: a line under it is as good as hidden. */
const PARSE_BAR_HEIGHT = 44;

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
    providers: [provideIcons({ lucideCheck, lucideCopy, lucideLink })],
    templateUrl: './code-editor.component.html',
    styleUrls: ['./code-editor.component.css'],
    encapsulation: ViewEncapsulation.None,
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class CodeEditorComponent implements AfterViewInit, OnDestroy {
  @ViewChild('myeditor') myEditor: ElementRef;
  @ViewChild('editorContainer') editorContainer: ElementRef<HTMLElement>;
  @ViewChild('actionsBar', { static: true }) private actionsBar: ElementRef<HTMLElement>;
  @ViewChild('shareButton') private shareButton?: ElementRef<HTMLElement>;

  /** There is no query to share */
  @Input() shareEmpty = false;
  @Output() readonly share = new EventEmitter<void>();

  /** The Copy XML button says Copied for a moment after it copied */
  copied = false;
  private copiedTimer: ReturnType<typeof setTimeout> | undefined;
  private readonly changeDetector = inject(ChangeDetectorRef);
  private readonly announcer = inject(LiveAnnouncer);
  private readonly notifications = inject(NotificationService);

  private editorView: EditorView;
  // Holds the light or dark theme so it can be swapped without recreating the editor
  private themeCompartment = new Compartment();
  private themeSubscription: Subscription;
  private skipValidationSubscription: Subscription;
  private treeSubscription: Subscription;
  private highlightSubscription: Subscription;
  private resizeObserver: ResizeObserver;
  /** The last render of the tree: the places of the nodes belong to its text. */
  private rendered: RenderedTree = { text: '', spans: new Map() };
  /** The node the tree has selected, whose lines the editor marks. The epoch is that of the query it is in. */
  private selection: { id: string; epoch: number } | null = null;
  /** A new node is selected and the editor has not shown it yet: it scrolls to it once, if it is out of sight. */
  private scrollToSelection = false;
  private readonly highlightInputs$ = new Subject<void>();
  // The undo history lives in a compartment so a render from the tree can drop it
  private historyCompartment = new Compartment();
  private readonly editorText = inject(EditorTextService);
  private readonly unparsedEdits = inject(UnparsedEditsService);
  private readonly commands = inject(BuilderCommandsService);
  private readonly shortcuts = inject(ShortcutDispatcherService);
  private unregisterEditor: () => void;
  private unregisterParse: () => void;
  private readonly queryActions = inject(QueryActionsService);
  private readonly shortcutKeys = inject(ShortcutKeysService);
  // The keys of the builder commands: the user can change them in Settings while the editor is open
  private shortcutKeymapCompartment = new Compartment();
  private shortcutKeysSubscription: Subscription;
  /** The Parse button says what the Parse key is now. */
  readonly parseTooltip$ = this.shortcutKeys.keys$('parse').pipe(map(keys => `${tooltipWithKeys('Load the XML into the query tree', keys)}. From the editor: Esc, then Tab.`));
  /** Set while a Parse or a discard replaces the edits, which a render from the tree must not do otherwise. */
  private replacingEdits = false;
  readonly hasUnparsedEdits$ = this.unparsedEdits.hasEdits$;
  private readonly listFilterDialog = inject(ListFilterDialogService);
  private readonly nameFilter = new EditorNameFilter(inject(ListFilterService), () => this.listFilterDialog.open());
  private readonly metadataNames = new EditorMetadataNames(
    inject(EntityEntityService), inject(AttributeEntityService), this.nameFilter);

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
    private store: QueryStore,
    private linterProviderService: LinterProviderService,
    private xmlParseService: XmlParseService,
    private skipValidation: SkipValidationService,
    private themeService: ThemeService
  ) { }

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
      autocompletion({ optionClass: option => option.type === LIST_FILTER_COMPLETION ? 'pe-list-filter-option' : '' }),
      rectangularSelection(),
      crosshairCursor(),
      highlightActiveLine(),
      highlightSelectionMatches(),
      // Before the editor keymap: Ctrl+Enter there inserts a blank line
      this.shortcutKeymapCompartment.of(this.shortcutKeymap()),
      keymap.of([...EDITOR_KEYMAP])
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
      nodeHighlight(),
      this.gutterWidthWatcher,
      // Typing at the end of a long line keeps the cursor out from under the buttons
      EditorView.coveredMargins.of(() => {
        const bar = this.actionsBar.nativeElement;
        const { width, left } = bar.getBoundingClientRect();
        return width ? { right: left, elt: bar } : null;
      }),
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

    this.shortcutKeysSubscription = this.shortcutKeys.changes$.pipe(skip(1)).subscribe(() => {
      this.editorView.dispatch({ effects: this.shortcutKeymapCompartment.reconfigure(this.shortcutKeymap()) });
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

    this.watchSelectedNode();
    // The same tree is not rendered again: a selection or a closed node changes nothing in the text
    this.treeSubscription = this.store.tree$.subscribe(tree => this.renderFromTree(render(tree)));

    this.unregisterParse = this.queryActions.register('parse', {
      // The button is on the Xml tab only: a hidden tab has no size
      canRun: () => this.editorView.scrollDOM.clientHeight > 0,
      run: () => {
        const result = this.parseXml();
        return result?.success ? { text: 'Parse' } : { text: 'Parse cancelled', muted: true };
      }
    });

    this.unregisterEditor = this.unparsedEdits.registerEditor({
      parse: options => this.parse(options),
      showTree: () => this.runReplacingEdits(() => this.showTree()),
      showText: text => this.replaceText(this.editorView.state.doc.toString(), text),
      reveal: position => this.reveal(position)
    });
    this.showRestoredText();
  }

  // Text of an earlier run that was not parsed: it takes the place of the tree text, as the user's edits do
  private showRestoredText() {
    const text = this.editorText.takeRestored();
    if (text !== null) {
      this.replaceText(this.editorView.state.doc.toString(), inEditorForm(text));
    }
  }

  /** The keys of the builder commands that work in the editor: the user's keys, or the defaults of the shortcut table. */
  private shortcutKeymap(): Extension {
    return keymap.of([...this.queryKeymap(), ...this.builderHistoryKeymap()]);
  }

  /** Execute and Parse from the editor. */
  private queryKeymap(): KeyBinding[] {
    return SHORTCUT_TABLE.filter(row => row.id === 'execute-in-editor' || row.id === 'parse-in-editor').flatMap(row => this.shortcutKeys.keysOf(row.id).map((keys): KeyBinding => ({
      key: codeMirrorKey(keys),
      preventDefault: true,
      run: () => this.shortcuts.runFromEditor(row.id, keys)
    })));
  }

  /**
   * The editor undoes its own text first. When it has nothing left to undo, the key goes to the builder history,
   * which is what the user means after a change in the tree: the editor history is dropped on every render.
   * The keys come from the shortcut table.
   */
  private builderHistoryKeymap(): KeyBinding[] {
    // `other` is the history on the opposite side: text that was undone keeps its redo, so the builder gets the key only when that is empty
    const own = {
      'undo-in-editor': { command: undo, depth: undoDepth, other: redoDepth },
      'redo-in-editor': { command: redo, depth: redoDepth, other: undoDepth }
    };
    return SHORTCUT_TABLE.filter(row => row.id in own).flatMap(row => this.shortcutKeys.keysOf(row.id).map((keys): KeyBinding => ({
      key: codeMirrorKey(keys),
      preventDefault: true,
      run: view => {
        const { command, depth, other } = own[row.id];
        if (depth(view.state) > 0) return command(view);
        return other(view.state) === 0 && this.shortcuts.runFromEditor(row.id, keys);
      }
    })));
  }

  /** Gives the editor the text of the tree also when the tree did not change, which a discard needs. */
  private showTree() {
    this.renderFromTree(render(this.store.state.tree));
  }

  private renderFromTree(rendered: RenderedTree) {
    this.rendered = rendered;
    const current = this.editorView.state.doc.toString();
    const hadEdits = current !== inEditorForm(this.editorText.treeText);

    this.editorText.giveTreeText(rendered.text, () => {
      if (current !== rendered.text && (!hadEdits || this.replacingEdits)) {
        this.replaceText(current, rendered.text);
      }
    });
    this.highlightInputs$.next();
  }

  /**
   * Only the part that differs is replaced, so the selection and the scroll position stay. The undo history is
   * dropped: its steps would apply to text that is no longer there.
   */
  private replaceText(current: string, text: string) {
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

  /**
   * Marks the lines of the selected node. The selection, the render and the unparsed edits each change what is
   * marked, so each only asks for a refresh. It runs after the current change is through, and not inside an
   * update of the editor, where it may not dispatch.
   */
  private watchSelectedNode() {
    this.highlightSubscription = merge(
      this.store.state$.pipe(tap(state => this.selectionChanged(state))),
      this.hasUnparsedEdits$,
      this.highlightInputs$
    ).pipe(observeOn(asapScheduler)).subscribe(() => this.refreshHighlight());

    // A hidden tab has no size: the scroll waits until the editor is on the screen again
    this.resizeObserver = new ResizeObserver(() => this.highlightInputs$.next());
    this.resizeObserver.observe(this.editorView.scrollDOM);
  }

  private selectionChanged({ selectedId, epoch }: BuilderState) {
    // Undo and Parse put a new query in place: the node with the same id is a new selection there
    if (this.selection?.id === selectedId && this.selection.epoch === epoch) {
      return;
    }
    this.selection = { id: selectedId, epoch };
    // Parse makes new nodes for the same selection, and the user stays where the text was edited
    this.scrollToSelection = !this.replacingEdits && !this.unparsedEdits.hasEdits;
  }

  private refreshHighlight() {
    const hasEdits = this.unparsedEdits.hasEdits;
    const span = hasEdits || !this.selection ? undefined : this.rendered.spans.get(this.selection.id);

    if (hasEdits) {
      this.scrollToSelection = false;
    }
    if ((span ?? null) !== this.editorView.state.field(nodeHighlightField)) {
      this.editorView.dispatch({ effects: setNodeHighlight.of(span ?? null) });
    }
    if (span && this.scrollToSelection) {
      this.scrollToNode(span);
    }
  }

  private scrollToNode(span: NodeSpan) {
    const view = this.editorView;
    if (!view.scrollDOM.clientHeight) {
      return;
    }
    this.scrollToSelection = false;

    // The user is working in the editor, or on the Parse button: the text stays where it is
    if (this.editorContainer.nativeElement.contains(document.activeElement)) {
      return;
    }
    const position = nodeViewPosition(view.state, span);
    if (!isLineVisible(view, position, PARSE_BAR_HEIGHT)) {
      view.dispatch({ effects: EditorView.scrollIntoView(position, { y: 'center' }) });
    }
  }

  ngOnDestroy(): void {
    this.highlightSubscription?.unsubscribe();
    this.resizeObserver?.disconnect();
    this.themeSubscription?.unsubscribe();
    this.shortcutKeysSubscription?.unsubscribe();
    this.skipValidationSubscription?.unsubscribe();
    this.treeSubscription?.unsubscribe();
    this.unregisterEditor?.();
    this.unregisterParse?.();
    clearTimeout(this.copiedTimer);
    this.metadataNames.dispose();
    this.nameFilter.dispose();
    this.editorView?.destroy();
    this.editorText.giveTreeText('', () => this.editorText.publish(''));
  }

  requestShare(): void {
    if (!this.shareEmpty) this.share.emit();
  }

  /** Copies the text of the editor, as it is shown: unparsed edits included. */
  focusShare(): void {
    this.shareButton?.nativeElement.focus();
  }

  async copyXml(): Promise<void> {
    try {
      await navigator.clipboard.writeText(this.editorText.text);
    } catch {
      this.notifications.showError('Could not copy the XML.');
      return;
    }
    this.copied = true;
    void this.announcer.announce('XML copied');
    clearTimeout(this.copiedTimer);
    // eslint-disable-next-line no-restricted-globals -- hides the "Copied" mark
    this.copiedTimer = setTimeout(() => {
      this.copied = false;
      this.changeDetector.markForCheck();
    }, 2000);
    this.changeDetector.markForCheck();
  }

  /** The Parse button, and the Parse key. */
  parseXml(): XmlParseResult | undefined {
    if (!this.editorView) {
      return undefined;
    }

    // A form field applies its text as the focus leaves, and the editor then shows it. This must happen before
    // the parse: during the parse the tree text replaces the text that is being parsed
    const field = this.commands.leaveFormField();
    const result = this.parse({ queryNotRun: false });
    if (!result.success) {
      // The code panel may lie over the text that has the error
      this.unparsedEdits.showEditor$.next();
      if (field) {
        focusKeepingListClosed(field);
      }
    }
    return result;
  }

  private parse(options: { queryNotRun: boolean }): XmlParseResult {
    // The new tree is rendered by the subscription, while the edits may still be replaced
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
