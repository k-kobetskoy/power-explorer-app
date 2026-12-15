import { EditorView, gutter, lineNumbers } from '@codemirror/view';
import { foldGutter } from "@codemirror/language";
import { Extension } from '@codemirror/state';

/** lucide circle-alert, drawn in black: only its shape is used, as a mask. */
const ERROR_MARKER_ICON = `url("data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="black" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">'
  + '<circle cx="12" cy="12" r="10"/><line x1="12" x2="12" y1="8" y2="12"/><line x1="12" x2="12.01" y1="16" y2="16"/></svg>')}")`;

/** lucide triangle-alert: the filled triangle and the "!" as two masks, so that each takes its own colour. */
const WARNING_MARKER_TRIANGLE = `url("data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="black" stroke="black" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">'
  + '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/></svg>')}")`;
const WARNING_MARKER_MARK = `url("data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="black" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">'
  + '<path d="M12 9v4"/><path d="M12 17h.01"/></svg>')}")`;

/**
 * Editor chrome (background, text, gutters, selection) reads the app's theme tokens, so it
 * follows the active theme by itself. The two theme objects below only differ in what has no token:
 * the syntax highlight palette and CodeMirror's `dark` flag, which selects its built-in base styles.
 * Syntax colours are the one place where literal colours stay: there is no semantic token for them.
 */
const chromeTheme = {
  '&': {
    backgroundColor: 'var(--background)',
    color: 'var(--foreground)',
    height: '100%'
  },
  '.cm-content': {
    caretColor: 'var(--foreground)',
    fontFamily: 'JetBrains Mono, monospace',
    fontSize: '13px',
    lineHeight: '1.5'
  },
  '.cm-cursor': {
    borderLeftColor: 'var(--foreground)',
    borderLeftWidth: '2px'
  },
  '.cm-activeLine': {
    backgroundColor: 'color-mix(in oklab, var(--foreground) 6%, transparent) !important'
  },
  '.cm-gutters': {
    backgroundColor: 'var(--card)',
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
    backgroundColor: 'var(--card)',
    color: 'var(--foreground)'
  },
  '.cm-selectionMatch': {
    backgroundColor: 'color-mix(in oklab, var(--ring) 40%, transparent) !important'
  },
  '.cm-selectionBackground': {
    backgroundColor: 'color-mix(in oklab, var(--ring) 30%, transparent) !important'
  },
  '.cm-matchingBracket, .cm-nonmatchingBracket': {
    backgroundColor: 'color-mix(in oklab, var(--ring) 40%, transparent) !important',
    color: 'var(--foreground)'
  },
  // Custom lint marker styling
  '.cm-lint-marker': {
    width: '15px',
    height: '15px',
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center'
  },
  // An error is a red circle with "!" (lucide circle-alert, like the marks in the tree); a warning is the
  // filled triangle of the tree in --warning, with the "!" in --warning-foreground. The icon is a mask over a semantic color: an SVG in background-image cannot read CSS variables
  '.cm-lint-marker-warning': {
    position: 'relative',
    backgroundImage: 'none',
    backgroundColor: 'var(--warning)',
    maskImage: WARNING_MARKER_TRIANGLE,
    maskSize: 'contain',
    maskRepeat: 'no-repeat',
    maskPosition: 'center',
    webkitMaskImage: WARNING_MARKER_TRIANGLE,
    webkitMaskSize: 'contain',
    webkitMaskRepeat: 'no-repeat',
    webkitMaskPosition: 'center',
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
      backgroundColor: 'var(--warning-foreground)',
      maskImage: WARNING_MARKER_MARK,
      maskSize: 'contain',
      maskRepeat: 'no-repeat',
      maskPosition: 'center',
      webkitMaskImage: WARNING_MARKER_MARK,
      webkitMaskSize: 'contain',
      webkitMaskRepeat: 'no-repeat',
      webkitMaskPosition: 'center'
    }
  },
  '.cm-lint-marker-error': {
    backgroundImage: 'none',
    backgroundColor: 'var(--destructive)',
    maskImage: ERROR_MARKER_ICON,
    maskSize: 'contain',
    maskRepeat: 'no-repeat',
    maskPosition: 'center',
    webkitMaskImage: ERROR_MARKER_ICON,
    webkitMaskSize: 'contain',
    webkitMaskRepeat: 'no-repeat',
    webkitMaskPosition: 'center',
    width: '15px',
    height: '15px',
    content: '""',
    /* Override any existing styles */
    '&::before': {
      display: 'none !important'
    },
    '&::after': {
      display: 'none !important'
    }
  }
};;

/**
 * Dark theme for the CodeMirror editor
 */
export const powerExplorerDarkTheme = EditorView.theme({
  ...chromeTheme,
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
 * Light theme for the CodeMirror editor: syntax colours come from CodeMirror's default highlight style
 */
export const powerExplorerLightTheme = EditorView.theme({
  ...chromeTheme
}, { dark: false });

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