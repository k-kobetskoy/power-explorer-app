/** Short forms for the FetchXML and the errors of the case tables. */
import { ExpectedError } from '../case-types';

export const fetchOf = (attributes: string, body: string): string => `<fetch ${attributes}>${body}</fetch>`;

export const entityOf = (name: string, body = ''): string => `<fetch><entity name="${name}">${body}</entity></fetch>`;

export const account = (body = ''): string => entityOf('account', body);

export const aggregateAccount = (body: string): string => fetchOf('aggregate="true"', `<entity name="account">${body}</entity>`);

export const filter = (body: string): string => `<filter>${body}</filter>`;

export const where = (conditions: string): string => account(filter(conditions));

export const attribute = (attributes: string): string => `<attribute ${attributes} />`;

export const condition = (attributes: string, body = ''): string => `<condition ${attributes}>${body}</condition>`;

export const values = (...texts: string[]): string => texts.map(text => `<value>${text}</value>`).join('');

export const order = (attributes: string): string => `<order ${attributes} />`;

export const link = (attributes: string, body = ''): string => `<link-entity ${attributes}>${body}</link-entity>`;

/** A link from account to its primary contact. */
export const contactLink = (attributes = '', body = ''): string =>
  link(`name="contact" from="contactid" to="primarycontactid" ${attributes}`, body);

export const off = (element: string): string => `<!-- off: ${element} -->`;

export const at = (field: string, message: string, extra: Omit<ExpectedError, 'field' | 'message'> = {}): ExpectedError =>
  ({ field, message, ...extra });
