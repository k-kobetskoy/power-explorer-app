/**
 * The error and warning icons: filled shapes drawn in `currentColor`, so a class only has to set `color`
 * (`.icon-error`, `.icon-warning` in styles.css). The paths are shared with the XML editor markers.
 */

/** A rounded square with the "!" cut out (even-odd), so the surface shows through it. */
export const ERROR_ICON_PATH =
  'M4 1h8a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3H4a3 3 0 0 1-3-3V4a3 3 0 0 1 3-3z'
  + 'M7 4.5a1 1 0 0 1 2 0v3.6a1 1 0 0 1-2 0z'
  + 'M8 10.2a1.2 1.2 0 1 0 0 2.4a1.2 1.2 0 1 0 0-2.4z';

/** The triangle, filled and stroked with round joins. */
export const WARNING_TRIANGLE_PATH = 'M8 2.3L14.5 13.7H1.5Z';

/** The "!" of the warning: a bar and a dot. */
export const WARNING_MARK_PATH =
  'M8 5.5a.95.95 0 0 0-.95.95v3.1a.95.95 0 0 0 1.9 0v-3.1A.95.95 0 0 0 8 5.5Zm0 5.6a1.05 1.05 0 1 0 0 2.1a1.05 1.05 0 1 0 0-2.1Z';

const SVG_OPEN = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="currentColor">';

/** For `provideIcons`. */
export const STATUS_ICONS = {
  peIconError: `${SVG_OPEN}<path fill-rule="evenodd" d="${ERROR_ICON_PATH}"/></svg>`,
  peIconWarning: `${SVG_OPEN}<path d="${WARNING_TRIANGLE_PATH}" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>`
    + `<path style="fill:var(--warning-foreground)" d="${WARNING_MARK_PATH}"/></svg>`
};
