/**
 * FetchXML boolean attributes are xs:boolean in fetch.xsd: true, false, 1 and 0.
 * Every reader of such a flag (forms, tree labels, validators, result table) goes through here.
 */
export function isFetchXmlTrue(value: string | null | undefined): boolean {
  const trimmed = (value ?? '').trim();
  return trimmed === 'true' || trimmed === '1';
}

export function isFetchXmlFalse(value: string | null | undefined): boolean {
  const trimmed = (value ?? '').trim();
  return trimmed === 'false' || trimmed === '0';
}

/** True for a value that fetch.xsd accepts as a boolean (an empty value is the same as no attribute). */
export function isFetchXmlBoolean(value: string | null | undefined): boolean {
  return (value ?? '').trim() === '' || isFetchXmlTrue(value) || isFetchXmlFalse(value);
}
