/** The message of a check that did not run to the end. A check that could not be made never counts as valid. */
export function couldNotCheckMessage(error: unknown): string {
  const message = (error as { message?: unknown } | null)?.message;
  const reason = typeof message === 'string' && message ? message : String(error);

  return `Could not check: ${reason}`;
}
