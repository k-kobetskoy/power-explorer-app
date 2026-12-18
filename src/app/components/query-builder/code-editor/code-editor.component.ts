// CodeEditorComponent - Fixing component declaration issue
import { NodeTreeService } from '../services/node-tree.service';
import { LinterProviderService } from '../services/xml-parsing-services/linter-provider.service';
import { ChangeDetectionStrategy, Component, ElementRef, Inject, OnDestroy, OnInit, ViewChild, ViewEncapsulation, DOCUMENT, AfterViewInit } from '@angular/core';
import { Observable, Subscription } from 'rxjs';
import { QueryRenderService } from '../services/query-render.service';
import { basicSetup, minimalSetup } from 'codemirror';

import { xml, xmlLanguage } from "@codemirror/lang-xml";
import { Compartment, EditorState, Extension } from '@codemirror/state';
import { keymap, EditorView, ViewPlugin, lineNumbers, highlightActiveLineGutter, highlightSpecialChars, drawSelection, dropCursor, rectangularSelection, crosshairCursor, highlightActiveLine, keymap as viewKeymap } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { forceLinting, lintGutter } from "@codemirror/lint"
import { foldGutter, foldService } from "@codemirror/language";
import { defaultHighlightStyle, syntaxHighlighting, indentOnInput, bracketMatching } from "@codemirror/language";
import { closeBrackets } from "@codemirror/autocomplete";
import { searchKeymap, highlightSelectionMatches } from "@codemirror/search";
import { autocompletion, completionKeymap } from "@codemirror/autocomplete";

import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { NgIcon } from '@ng-icons/core';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { HlmTooltip } from '@spartan-ng/helm/tooltip';
import { XmlParseService } from '../services/xml-parsing-services/xml-parse.service';
import { SkipValidationService } from '../services/skip-validation.service';


// Import theme configuration from dedicated file
import { powerExplorerThemeFor, foldGutterStyle, customFoldGutter } from './code-editor.theme';
import { ThemeService } from 'src/app/services/theme.service';

@Component({
    imports: [
    ReactiveFormsModule,
    NgIcon,
    HlmButtonImports,
    HlmTooltip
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
  editorFormControl = new FormControl('');

  xmlRequest$: Observable<string>;
  xmlSyntaxErrors: any;
  private editorView: EditorView;
  // Holds the light or dark theme so it can be swapped without recreating the editor
  private themeCompartment = new Compartment();
  private themeSubscription: Subscription;
  private skipValidationSubscription: Subscription;

  // Publishes the gutter width and the horizontal scrollbar height so the floating Parse button
  // stays right of the line numbers and above the scrollbar
  private gutterWidthWatcher = ViewPlugin.define(view => {
    const sync = () => view.requestMeasure({
      key: 'pe-parse-button-position',
      read: v => ({
        gutter: v.dom.querySelector<HTMLElement>('.cm-gutters')?.offsetWidth ?? 0,
        scrollbar: v.scrollDOM.offsetHeight - v.scrollDOM.clientHeight
      }),
      write: ({ gutter, scrollbar }) => {
        const style = this.editorContainer.nativeElement.style;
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
    private themeService: ThemeService,
    @Inject(DOCUMENT) private document: Document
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
      history(),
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
        ...defaultKeymap,
        ...searchKeymap,
        ...historyKeymap,
        ...completionKeymap,
        indentWithTab
      ])
    ];

    const linter = this.linterProviderService.getLinter();

    const editorExtensions: Extension = [
      customBasicSetup,
      xml({ elements: [{ name: 'fetch', children: ['attribute', 'filter', 'link-entity', 'order', 'paging', 'value', 'link-entity'] }, xmlLanguage] }),
      this.themeCompartment.of(powerExplorerThemeFor('dark')),
      foldGutterStyle,
      customFoldGutter,
      linter,
      lintGutter({ hoverTime: 100 }),
      this.gutterWidthWatcher];

    const initialState = EditorState.create({
      doc: '',
      extensions: editorExtensions
    });

    this.editorView = new EditorView({
      state: initialState,
      parent: this.myEditor.nativeElement,
      extensions: [
        keymap.of([...defaultKeymap, ...historyKeymap]),
        history(),
      ]
    });

    this.themeSubscription = this.themeService.resolvedTheme$.subscribe(theme => {
      this.editorView.dispatch({
        effects: this.themeCompartment.reconfigure(powerExplorerThemeFor(theme))
      });
    });

    // The linter reads the switch when it runs: run it again when the switch changes
    this.skipValidationSubscription = this.skipValidation.changes$.subscribe(() => forceLinting(this.editorView));

    this.xmlRequest$.subscribe(xml => {
      this.editorView.dispatch({
        changes: { from: 0, to: this.editorView.state.doc.length, insert: xml }
      });
    });
  }

  ngOnDestroy(): void {
    this.themeSubscription?.unsubscribe();
    this.skipValidationSubscription?.unsubscribe();
  }

  // Method to handle the Parse XML button click
  parseXml() {
    if (this.editorView) {
      this.xmlParseService.parseXmlManually(this.editorView);
    }
  }
}
