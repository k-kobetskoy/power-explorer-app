import { Directive, ElementRef, Input, OnChanges, OnDestroy, OnInit, SimpleChanges, inject } from '@angular/core';
import { defaultKeymap } from '@codemirror/commands';
import { Compartment, EditorState, Extension } from '@codemirror/state';
import { EditorView, drawSelection, highlightSpecialChars, keymap, lineNumbers } from '@codemirror/view';
import { Subscription } from 'rxjs';
import { ThemeService } from 'src/app/services/theme.service';
import { chromeTheme } from '../code-editor/code-editor.theme';

/** A part of a panel: as high as its text, which stands alone, so '://' is not drawn as one sign. */
const FITTED = {
  '&': { backgroundColor: 'var(--background)', color: 'var(--foreground)' },
  '&.cm-focused': { outline: 'none', boxShadow: 'inset 0 0 0 1px var(--ring)' },
  '.cm-content': {
    ...chromeTheme['.cm-content'], caretColor: 'var(--foreground)', fontVariantLigatures: 'none', padding: '0 12px 10px'
  },
  '.cm-line': { padding: '0' }
};

/** The colors of the XML editor, with the text in the color of the app: there is no syntax to color. */
function codeTheme(theme: 'light' | 'dark', fitted: boolean): Extension {
  return EditorView.theme({
    ...chromeTheme,
    '&': { ...chromeTheme['&'], color: 'var(--foreground)' },
    '.cm-content': { ...chromeTheme['.cm-content'], caretColor: 'var(--foreground)' },
    ...(fitted && FITTED)
  }, { dark: theme === 'dark' });
}

/** Code to read and copy. The scroll position stays when the text changes. */
@Directive({ selector: '[appReadOnlyCode]' })
export class ReadOnlyCodeDirective implements OnInit, OnChanges, OnDestroy {
  @Input('appReadOnlyCode') text = '';
  @Input() wrap = false;
  @Input() label = '';
  /** As high as its text and without line numbers, for a code that is one of several. */
  @Input() fitted = false;

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly themes = inject(ThemeService);
  private readonly theme = new Compartment();
  private view: EditorView | undefined;
  private subscription: Subscription | undefined;

  ngOnInit(): void {
    this.view = new EditorView({
      parent: this.host.nativeElement,
      state: EditorState.create({
        doc: this.text,
        extensions: [
          this.fitted ? [] : lineNumbers(),
          highlightSpecialChars(),
          drawSelection(),
          keymap.of(defaultKeymap),
          EditorState.readOnly.of(true),
          this.wrap ? EditorView.lineWrapping : [],
          this.theme.of(codeTheme('dark', this.fitted)),
          EditorView.contentAttributes.of({ 'aria-label': this.label, 'aria-readonly': 'true' })
        ]
      })
    });
    this.subscription = this.themes.resolvedTheme$.subscribe(theme =>
      this.view!.dispatch({ effects: this.theme.reconfigure(codeTheme(theme, this.fitted)) }));
  }

  ngOnChanges({ text }: SimpleChanges): void {
    if (this.view && text) {
      this.replace(this.view.state.doc.toString(), this.text);
    }
  }

  ngOnDestroy(): void {
    this.subscription?.unsubscribe();
    this.view?.destroy();
  }

  // Only the part that differs: the scroll position and the selection stay
  private replace(current: string, next: string): void {
    let start = 0;
    while (start < current.length && current[start] === next[start]) start++;
    let end = 0;
    while (end < current.length - start && end < next.length - start && current[current.length - 1 - end] === next[next.length - 1 - end]) end++;
    this.view!.dispatch({ changes: { from: start, to: current.length - end, insert: next.slice(start, next.length - end) } });
  }
}
