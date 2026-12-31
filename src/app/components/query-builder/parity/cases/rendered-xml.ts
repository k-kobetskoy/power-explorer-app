/** Short forms for the XML the action cases expect: as the builder writes it, without line breaks and indent. */

export function el(tag: string, attributes = '', ...children: string[]): string {
  const open = attributes ? `${tag} ${attributes}` : tag;
  const body = children.join('');
  return body ? `<${open}>${body}</${tag}>` : `<${open} />`;
}

export const fetch = (...children: string[]): string => el('fetch', '', ...children);

export const entity = (name: string, ...children: string[]): string => el('entity', name && `name="${name}"`, ...children);

export const accountQuery = (...children: string[]): string => fetch(entity('account', ...children));

export const attr = (name: string, ...more: string[]): string => el('attribute', [name && `name="${name}"`, ...more].filter(Boolean).join(' '));

export const filter = (...children: string[]): string => el('filter', '', ...children);

export const condition = (attributes: string, ...children: string[]): string => el('condition', attributes, ...children);

export const link = (attributes: string, ...children: string[]): string => el('link-entity', attributes, ...children);

export const order = (attributes: string): string => el('order', attributes);

export const value = (text = ''): string => text ? `<value>${text}</value>` : '<value />';

/** A turned-off node with its subtree. */
export const off = (element: string): string => `<!-- off: ${element} -->`;

/** A turned-off node with nodes under it, written on several lines. */
export const offBlock = (element: string): string => `<!-- off:${element}-->`;
