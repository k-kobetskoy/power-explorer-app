import { Injectable } from '@angular/core';
import { BehaviorSubject, Observable } from 'rxjs';
import { parse } from '../components/query-builder/core/parse';
import { ModelNode } from '../components/query-builder/core/model-node';
import { newNodeId } from '../components/query-builder/store/node-id';

export const DEFAULT_QUERY_STORAGE_KEY = 'power-explorer.default-query';

export interface DefaultQuery {
  readonly xml: string;
  /** Null when the text cannot be read */
  readonly tree: ModelNode | null;
  /** Why the text cannot be read */
  readonly error: string | null;
}

/** Owns the query that a new tab and Reset start with. The text is read once, when it is set. */
@Injectable({ providedIn: 'root' })
export class DefaultQueryService {
  private readonly querySubject = new BehaviorSubject(toDefaultQuery(this.readStoredText()));

  /** Null when no default query is set */
  readonly query$: Observable<DefaultQuery | null> = this.querySubject.asObservable();

  get query(): DefaultQuery | null {
    return this.querySubject.value;
  }

  /** A tree of the query with ids of its own. Null when there is no query that can be read */
  newTree(): ModelNode | null {
    return this.query?.tree ? toDefaultQuery(this.query.xml)!.tree : null;
  }

  /** Null removes the default query */
  set(xml: string | null): void {
    try {
      if (xml === null) {
        localStorage.removeItem(DEFAULT_QUERY_STORAGE_KEY);
      } else {
        localStorage.setItem(DEFAULT_QUERY_STORAGE_KEY, xml);
      }
    } catch {
      // Storage can be unavailable; the choice then only lasts for this session
    }
    this.querySubject.next(toDefaultQuery(xml));
  }

  private readStoredText(): string | null {
    try {
      return localStorage.getItem(DEFAULT_QUERY_STORAGE_KEY);
    } catch {
      return null;
    }
  }
}

function toDefaultQuery(xml: string | null): DefaultQuery | null {
  if (xml === null) return null;

  const result = parse(xml, { unknownAttributes: 'warning', newId: newNodeId });
  if (!('errors' in result)) return { xml, tree: result.tree, error: null };

  const [{ from, message, global }] = result.errors;
  const line = global ? '' : `Line ${xml.slice(0, from).split('\n').length}: `;
  return { xml, tree: null, error: `${line}${message}` };
}
