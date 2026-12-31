/** What a turned-off node's comment starts with: `<!-- off: <attribute name="revenue" /> -->`. */
export const OFF_MARKER = ' off:';

const OFF_COMMENT = /^\s*off:/;

/** Whether the text of a comment (between `<!--` and `-->`) starts with the marker. */
export function isTurnedOffComment(text: string): boolean {
  return OFF_COMMENT.test(text);
}

/** What follows the marker, written back as it was before escapeCommentText. */
export function turnedOffBody(text: string): string {
  return unescapeCommentText(text.replace(OFF_COMMENT, '')).trim();
}

/**
 * Makes text fit inside a comment. XML does not allow `--` in a comment, so each one is written as `-&#45;`.
 * A reference that is already there is escaped once more, so that a turned-off node inside a turned-off node
 * is not changed back at the wrong level: unescaping undoes exactly one level.
 */
export function escapeCommentText(text: string): string {
  return text.replace(/&((?:amp;)*#45;)/g, '&amp;$1').replace(/--/g, '-&#45;');
}

export function unescapeCommentText(text: string): string {
  return text.replace(/&#45;/g, '-').replace(/&amp;((?:amp;)*#45;)/g, '&$1');
}
