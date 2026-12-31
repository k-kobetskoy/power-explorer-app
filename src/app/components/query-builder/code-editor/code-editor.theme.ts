import { EditorView, gutter, lineNumbers } from '@codemirror/view';
import { HighlightStyle, defaultHighlightStyle, foldGutter, syntaxHighlighting } from "@codemirror/language";
import { tags } from '@lezer/highlight';
import { Extension } from '@codemirror/state';
import { ERROR_ICON_PATH, WARNING_MARK_PATH, WARNING_TRIANGLE_PATH } from '../../shared/status-icons';

/** The shapes of a marker, drawn in black: only their shape is used, as a mask over a semantic color. */
const svgMask = (shapes: string) => `url("data:image/svg+xml,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="black">${shapes}</svg>`)}")`;

const ERROR_MARKER_SHAPE = svgMask(`<path fill-rule="evenodd" d="${ERROR_ICON_PATH}"/>`);
const WARNING_MARKER_SHAPE = svgMask(`<path d="${WARNING_TRIANGLE_PATH}" stroke="black" stroke-width="2" stroke-linejoin="round"/>`);
const WARNING_MARKER_MARK = svgMask(`<path d="${WARNING_MARK_PATH}"/>`);

const mask = (image: string) => ({
  maskImage: image,
  maskSize: 'contain',
  maskRepeat: 'no-repeat',
  maskPosition: 'center',
  webkitMaskImage: image,
  webkitMaskSize: 'contain',
  webkitMaskRepeat: 'no-repeat',
  webkitMaskPosition: 'center'
});

/** A lint marker like the status icons of the tree: the shape in the status colour, the "!" on top in its foreground colour. */
const filledMarker = (shape: string, mark: string, fill: string, markColor: string) => ({
  position: 'relative',
  backgroundImage: 'none',
  backgroundColor: fill,
  ...mask(shape),
  width: '15px',
  height: '15px',
  content: '""',
  '&::before': {
    display: 'none !important'
  },
  '&::after': {
    content: '""',
    position: 'absolute',
    inset: '0',
    backgroundColor: markColor,
    ...mask(mark)
  }
});

/** The list filter icon of the lists, drawn in black for a mask. */
const LIST_FILTER_ICON = `url("data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="black" stroke-width="2" stroke-linecap="round"><path d="M2 5h20M6 12h12M9 19h6"/></svg>')}")`;

const underline = (color: string) => ({
  backgroundImage: 'none',
  paddingBottom: '0',
  textDecoration: `underline wavy ${color}`,
  textDecorationSkipInk: 'none',
  textUnderlineOffset: '3px'
});

/**
 * Editor chrome (background, text, gutters, selection) reads the app's theme tokens, so it
 * follows the active theme by itself. The two theme objects below only differ in what has no token:
 * the syntax highlight palette and CodeMirror's `dark` flag, which selects its built-in base styles.
 * Syntax colours are the one place where literal colours stay: there is no semantic token for them.
 */
export const chromeTheme = {
  '&': {
    backgroundColor: 'var(--background)',
    color: 'var(--editor-foreground)',
    height: '100%'
  },
  '.cm-content': {
    caretColor: 'var(--editor-foreground)',
    fontFamily: 'JetBrains Mono, monospace',
    fontSize: '13px',
    lineHeight: '1.5'
  },
  '.cm-cursor': {
    borderLeftColor: 'var(--editor-foreground)',
    borderLeftWidth: '2px'
  },
  '.cm-activeLine': {
    backgroundColor: 'color-mix(in oklab, var(--editor-foreground) 6%, transparent) !important'
  },
  // The lines of the selected node (see node-highlight.ts). The cursor line has an !important fill, so it needs its own rule
  '.pe-node-tag-line': {
    backgroundColor: 'var(--row-selected)'
  },
  '.cm-activeLine.pe-node-tag-line': {
    backgroundColor: 'color-mix(in oklab, var(--editor-foreground) 13%, transparent) !important'
  },
  '.pe-node-stripe-gutter': {
    minWidth: '2px'
  },
  '.pe-node-stripe': {
    width: '2px',
    height: '100%',
    backgroundColor: 'var(--muted-foreground)'
  },
  '.cm-foldPlaceholder': {
    backgroundColor: 'var(--field)',
    border: '1px solid var(--input)',
    color: 'var(--muted-foreground)'
  },
  '.pe-node-hidden .cm-foldPlaceholder': {
    backgroundColor: 'var(--row-selected)',
    border: '1px solid var(--muted-foreground)',
    color: 'var(--foreground)'
  },
  '.cm-gutters': {
    backgroundColor: 'var(--muted)',
    color: 'var(--muted-foreground)',
    border: 'none'
  },
  '.cm-foldGutter': {
    color: 'var(--muted-foreground)'
  },
  '.cm-lineNumbers': {
    color: 'var(--muted-foreground)',
    fontSize: '13px',
    paddingTop: '2px',
    fontFamily: 'JetBrains Mono, monospace',
  },
  '.cm-activeLineGutter': {
    backgroundColor: 'var(--muted)',
    color: 'var(--editor-foreground)'
  },
  '.cm-selectionMatch': {
    backgroundColor: 'color-mix(in oklab, var(--ring) 40%, transparent) !important'
  },
  '.cm-selectionBackground': {
    backgroundColor: 'color-mix(in oklab, var(--ring) 30%, transparent) !important'
  },
  '.cm-matchingBracket, .cm-nonmatchingBracket': {
    backgroundColor: 'color-mix(in oklab, var(--ring) 40%, transparent) !important',
    color: 'var(--editor-foreground)'
  },
  // Custom lint marker styling
  '.cm-lint-marker': {
    width: '15px',
    height: '15px',
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center'
  },
  // Markers are the filled status icons of the tree. The icon is a mask over a semantic color: an SVG in background-image cannot read CSS variables
  '.cm-lint-marker-warning': filledMarker(WARNING_MARKER_SHAPE, WARNING_MARKER_MARK, 'var(--warning)', 'var(--warning-foreground)'),
  '.cm-lint-marker-error': {
    backgroundImage: 'none',
    backgroundColor: 'var(--error-icon)',
    ...mask(ERROR_MARKER_SHAPE),
    width: '15px',
    height: '15px',
    content: '""',
    '&::before': { display: 'none !important' },
    '&::after': { display: 'none !important' }
  },
  // The wave under a diagnostic is a text decoration: the SVG that CodeMirror draws in background-image cannot read CSS variables
  // The last row of a list of names: what the list filter hides
  '.pe-list-filter-option:not([aria-selected])': { color: 'var(--muted-foreground)' },
  '.cm-completionIcon-list-filter::after': {
    content: '""',
    display: 'inline-block',
    width: '13px',
    height: '13px',
    verticalAlign: '-2px',
    backgroundColor: 'currentColor',
    ...mask(LIST_FILTER_ICON)
  },
  '.cm-lintRange-error': underline('var(--error-icon)'),
  '.cm-lintRange-warning': underline('var(--warning)'),
  '.cm-diagnostic-error': { borderLeftColor: 'var(--error-icon)' },
  '.cm-diagnostic-warning': { borderLeftColor: 'var(--warning)' }
};

/**
 * A comment (also a turned-off node) is muted in both themes. The rule is aimed at the class that the highlight style gives
 * to comments, because the style colours them brown or orange, and a token class alone would not win.
 */
const mutedComments = (style: HighlightStyle) => ({
  [`.cm-line .${style.style([tags.comment])}`]: { color: 'var(--editor-muted-foreground)' }
});

/**
 * Dark theme for the CodeMirror editor
 */
export const powerExplorerDarkTheme = EditorView.theme({
  ...chromeTheme,
  ...mutedComments(defaultHighlightStyle),
  '.cm-line': {
    color: '#A8A8A8',
  },
  '.cm-line .ͼi': {
    color: '#86B9D3',
  },
  '.cm-line .ͼc': {
    color: '#9b95c7',
  },
  '.cm-line .ͼd': {
    color: '#7db19c',
  },
  '.cm-line .ͼe': {
    color: '#c4d386',
  }
}, { dark: true });

/**
 * The default highlight style with darker tag names: #008855 is 4.45:1 on the background, #006b45 is 6.49:1,
 * and 5.3:1 on the fill of a selected node. A style that is set replaces the fallback, so it repeats the default rules.
 */
const lightHighlightStyle = HighlightStyle.define([...defaultHighlightStyle.specs, { tag: tags.tagName, color: '#006b45' }]);

/**
 * Light theme for the CodeMirror editor: syntax colours come from CodeMirror's default highlight style
 */
export const powerExplorerLightTheme: Extension = [
  EditorView.theme({
    ...chromeTheme,
    ...mutedComments(lightHighlightStyle)
  }, { dark: false }),
  syntaxHighlighting(lightHighlightStyle)
];

/** The theme extension for a resolved app theme, to be swapped through a Compartment */
export function powerExplorerThemeFor(theme: 'light' | 'dark'): Extension {
  return theme === 'dark' ? powerExplorerDarkTheme : powerExplorerLightTheme;
}

/**
 * Custom fold gutter style
 */
export const foldGutterStyle = EditorView.theme({
  ".cm-foldMarker": {
    width: "14px",
    height: "14px",
    display: "inline-flex",
    marginTop: '3px',
    alignItems: "center",
    justifyContent: "center",
    cursor: "pointer"
  }
});

/**
 * Custom fold gutter configuration with SVG icon
 */
export const customFoldGutter = foldGutter({
  markerDOM: (open) => {
    const marker = document.createElement("div");
    marker.className = "cm-foldMarker";
    
    if (open) {
      // Open state - downward arrow
      marker.innerHTML = `
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none" xmlns="http://www.w3.org/2000/svg">
          <path d="M3.5 5.25L7 8.75L10.5 5.25" stroke="currentColor" stroke-width="1.35417" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
      `;
    } else {
      // Closed state - rightward arrow
      marker.innerHTML = `
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none" xmlns="http://www.w3.org/2000/svg" style="transform: rotate(-90deg);">
          <path d="M3.5 5.25L7 8.75L10.5 5.25" stroke="currentColor" stroke-width="1.35417" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
      `;
    }
    
    return marker;
  }
}); 