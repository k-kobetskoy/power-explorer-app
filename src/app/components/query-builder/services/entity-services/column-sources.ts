/** The columns that the forms and the views of a table show, read from their XML. Names are in lower case. */

export function toFormColumns(response: { value?: { formxml?: string | null }[] }): string[] {
  // Only controls are on the form: <hiddencontrols> holds its columns in <data> elements
  return columnsOf((response?.value ?? []).map(form => form.formxml), 'control[datafieldname]', 'datafieldname');
}

export function toViewColumns(response: { value?: { fetchxml?: string | null }[] }): string[] {
  // Only the main table: the columns of a link-entity belong to another one
  return columnsOf((response?.value ?? []).map(view => view.fetchxml), 'fetch > entity > attribute[name]', 'name');
}

function columnsOf(documents: (string | null | undefined)[], selector: string, attribute: string): string[] {
  const parser = new DOMParser();
  const columns = new Set<string>();

  for (const text of documents) {
    if (!text) continue;
    parser.parseFromString(text, 'text/xml').querySelectorAll(selector)
      .forEach(element => columns.add(element.getAttribute(attribute)!.trim().toLowerCase()));
  }

  columns.delete('');
  return [...columns];
}
