/** The time of the requests in the footer: milliseconds, then seconds, then minutes and seconds. */
export function queryTimeLabel(milliseconds: number): string {
  const rounded = Math.round(milliseconds);
  if (rounded < 1000) {
    return `${rounded} ms`;
  }

  // compared after rounding, so that 59,960 ms is not shown as "60.0 s"
  if (Math.round(milliseconds / 100) < 600) {
    return `${(milliseconds / 1000).toFixed(1)} s`;
  }

  const seconds = Math.round(milliseconds / 1000);
  return `${Math.floor(seconds / 60)} min ${seconds % 60} s`;
}
