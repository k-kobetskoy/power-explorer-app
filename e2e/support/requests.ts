import { Page, Route } from '@playwright/test';
import { isDataverseHost } from '../../shared/dataverse-hosts';
import { DISCOVERY_ORIGIN } from '../../shared/discovery';

/** The list of tables, as the app asks for it. */
export const ENTITY_LIST = /\/EntityDefinitions\?\$select=LogicalName,DisplayName,EntitySetName/;

/** The column list of a table, for the form and for the join (both start the same way). */
export const columnList = (entity: string): RegExp => new RegExp(`/EntityDefinitions\\(LogicalName='${entity}'\\)/Attributes\\?`);

/** The relationships of a table, as the link-entity form asks for them. */
export const relationshipsOf = (entity: string): RegExp =>
  new RegExp(`/EntityDefinitions\\(LogicalName='${entity}'\\)\\?\\$select=LogicalName&\\$expand=`);

/** A query that is sent to Dataverse as FetchXML. */
export const QUERY_REQUEST = /\/api\/data\/v9\.2\/[a-z0-9_]+\?fetchXml=/;

export interface RequestLog {
  /** The place in the list of requests, to ask for what came after it */
  mark(): number;
  /** The addresses requested since the mark (or since the start) */
  since(mark?: number): string[];
}

/** Records every request of the window, so that a test can ask where the requests went between two moments. */
export function logRequests(window: Page): RequestLog {
  const urls: string[] = [];
  window.on('request', request => urls.push(request.url()));
  return { mark: () => urls.length, since: (mark = 0) => urls.slice(mark) };
}

/** The Dataverse origins in the addresses; the discovery service, which only lists environments, is left out. */
export function environmentOriginsOf(urls: string[]): string[] {
  return [...new Set(urls.flatMap(address => {
    try {
      const url = new URL(address);
      return isDataverseHost(url.hostname.toLowerCase()) && url.origin !== DISCOVERY_ORIGIN ? [url.origin] : [];
    } catch {
      return [];
    }
  }))];
}

export const requestsTo = (urls: string[], origins: string[]): string[] =>
  urls.filter(address => origins.includes(new URL(address).origin));

export const originOf = (route: Route): string => new URL(route.request().url()).origin;

/** The answer a faked metadata request gets; the page may read it from the other origin. */
export function jsonResponse(value: unknown[]): { status: number; contentType: string; headers: Record<string, string>; body: string } {
  return {
    status: 200,
    contentType: 'application/json',
    headers: { 'access-control-allow-origin': '*' },
    body: JSON.stringify({ value })
  };
}
