import { Injectable, OnDestroy } from '@angular/core';
import { Observable, Subject, startWith, switchMap } from 'rxjs';
import {
  QueryPlace, SavedEnvironment, SavedQuery, findNameHolder, folderSpelling, freeName, isFolderTaken, toSavedQuery
} from './saved-query';
import { ConflictChoice, ImportPlan, ImportedQuery, planImport } from './saved-query-transfer';

export const SAVED_QUERY_DATABASE = 'power-explorer';
const STORE = 'saved-queries';
const CHANNEL = 'power-explorer.saved-queries';

export class NameTakenError extends Error {
  constructor(readonly holder: SavedQuery) {
    super('The name is taken');
  }
}

/** Another tab saved the query after this one read it */
export class QueryChangedError extends Error {}

/** The query was deleted */
export class QueryGoneError extends Error {}

export class FolderTakenError extends Error {}

export class StorageFullError extends Error {}

export type NewQuery = QueryPlace & { xml: string };

/**
 * The saved queries of this device, in IndexedDB. Every change checks and writes in one transaction, so two tabs or two
 * pages of the extension cannot overwrite each other.
 */
@Injectable({ providedIn: 'root' })
export class SavedQueryStorage implements OnDestroy {
  private database: Promise<IDBDatabase> | null = null;
  private readonly changed = new Subject<void>();
  /** Tells the other pages of the app */
  private readonly channel = new BroadcastChannel(CHANNEL);
  private persistenceAsked = false;

  /** Emits when the queries changed, here or in another page */
  readonly changes$: Observable<void> = this.changed;

  constructor() {
    this.channel.onmessage = () => this.changed.next();
  }

  ngOnDestroy(): void {
    this.channel.close();
    void this.database?.then(database => database.close(), () => {});
    this.database = null;
  }

  list(): Promise<SavedQuery[]> {
    return this.transaction('readonly', all => all);
  }

  /** The queries now and after each change. Null when they cannot be read */
  watch(): Observable<SavedQuery[] | null> {
    return this.changes$.pipe(startWith(undefined), switchMap(() => this.list().catch(() => null)));
  }

  /** `replace` is the id of the query the user agreed to replace */
  create({ name, folder, environment, xml }: NewQuery, replace?: string): Promise<SavedQuery> {
    return this.write((all, store) => {
      const place = { name, environment, folder: folderSpelling(all, environment, folder) };
      const holder = findNameHolder(all, place);
      if (holder && holder.id !== replace) throw new NameTakenError(holder);

      const query: SavedQuery = {
        ...place,
        xml,
        id: holder?.id ?? crypto.randomUUID(),
        revision: (holder?.revision ?? 0) + 1,
        modifiedAt: Date.now()
      };
      store.put(query);
      return query;
    });
  }

  /** Writes the text. `revision` is the one the caller read */
  update(id: string, revision: number, xml: string): Promise<SavedQuery> {
    return this.write((all, store) => {
      const current = find(all, id);
      if (current.revision !== revision) throw new QueryChangedError();
      const query = { ...current, xml, revision: revision + 1, modifiedAt: Date.now() };
      store.put(query);
      return query;
    });
  }

  /** Renames or moves. The text and its revision stay: a tab that has the query can still save */
  place(id: string, { name, folder, environment }: QueryPlace): Promise<SavedQuery> {
    return this.write((all, store) => {
      const current = find(all, id);
      const others = all.filter(query => query.id !== id);
      const place = { name, environment, folder: folderSpelling(others, environment, folder) };
      const holder = findNameHolder(others, place);
      if (holder) throw new NameTakenError(holder);

      const query = { ...current, ...place, modifiedAt: Date.now() };
      store.put(query);
      return query;
    });
  }

  /** Returns what was removed, for Undo */
  remove(ids: readonly string[]): Promise<SavedQuery[]> {
    return this.write((all, store) => {
      const removed = all.filter(query => ids.includes(query.id));
      removed.forEach(query => store.delete(query.id));
      return removed;
    });
  }

  restore(queries: readonly SavedQuery[]): Promise<void> {
    return this.write((all, store) => {
      const present = [...all];
      for (const query of queries) {
        if (present.some(other => other.id === query.id)) continue;
        // The name may have been taken meanwhile
        const restored = { ...query, name: freeName(present, query) };
        present.push(restored);
        store.put(restored);
      }
    });
  }

  /** `environments` are those the folder name must be free in */
  renameFolder(ids: readonly string[], folder: string, environments: readonly (SavedEnvironment | null)[]): Promise<void> {
    return this.write((all, store) => {
      if (isFolderTaken(all, ids, folder, environments)) throw new FolderTakenError();

      all.filter(query => ids.includes(query.id)).forEach(query => store.put({ ...query, folder }));
    });
  }

  /** All of the file or nothing */
  import(queries: readonly ImportedQuery[], choice: ConflictChoice): Promise<ImportPlan> {
    return this.write((all, store) => {
      const plan = planImport(all, queries, choice, () => crypto.randomUUID());
      plan.writes.forEach(query => store.put(query));
      return plan;
    });
  }

  private async write<T>(change: (all: SavedQuery[], store: IDBObjectStore) => T): Promise<T> {
    const result = await this.transaction('readwrite', change);
    this.changed.next();
    this.channel.postMessage('changed');
    this.askToPersist();
    return result;
  }

  private async transaction<T>(mode: IDBTransactionMode, run: (all: SavedQuery[], store: IDBObjectStore) => T): Promise<T> {
    const database = await this.open();
    return new Promise((resolve, reject) => {
      const transaction = database.transaction(STORE, mode);
      const store = transaction.objectStore(STORE);
      let result: T;
      let failure: unknown;
      const read = store.getAll();
      // Nothing is awaited in here: the transaction would end
      read.onsuccess = () => {
        try {
          result = run(read.result.map(toSavedQuery).filter((query): query is SavedQuery => !!query), store);
        } catch (error) {
          failure = error;
          transaction.abort();
        }
      };
      transaction.oncomplete = () => resolve(result);
      transaction.onabort = () => reject(asStorageError(failure ?? transaction.error));
    });
  }

  private open(): Promise<IDBDatabase> {
    this.database ??= new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(SAVED_QUERY_DATABASE, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'id' });
      request.onsuccess = () => {
        const database = request.result;
        // A newer version of the app in another page must not be held back
        database.onversionchange = () => {
          database.close();
          this.database = null;
        };
        resolve(database);
      };
      request.onerror = () => reject(asStorageError(request.error));
    }).catch(error => {
      this.database = null;
      throw error;
    });
    return this.database;
  }

  // Without it the browser may clear the storage when the disk is full
  private askToPersist(): void {
    if (this.persistenceAsked) return;
    this.persistenceAsked = true;
    navigator.storage?.persist?.().catch(() => {});
  }
}

function find(all: readonly SavedQuery[], id: string): SavedQuery {
  const query = all.find(other => other.id === id);
  if (!query) throw new QueryGoneError();
  return query;
}

function asStorageError(error: unknown): unknown {
  return (error as Error | null)?.name === 'QuotaExceededError' ? new StorageFullError() : error;
}
