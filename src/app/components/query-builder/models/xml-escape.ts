/** Escapes a value for a double-quoted XML attribute: &, <, >, " and the line breaks and tabs that an XML parser would turn into spaces. */
export function escapeXmlAttribute(value: string): string {
    return escapeXmlText(value).replace(/"/g, '&quot;')
        .replace(/\n/g, '&#10;').replace(/\r/g, '&#13;').replace(/\t/g, '&#9;');
}

/** Escapes XML element text: &, < and >. */
export function escapeXmlText(value: string): string {
    return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
