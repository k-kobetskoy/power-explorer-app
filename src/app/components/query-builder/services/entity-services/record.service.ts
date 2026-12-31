import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Observable, catchError, defer, map, merge, of, pairwise, scan, startWith, tap } from 'rxjs';
import { API_ENDPOINTS } from 'src/app/config/api-endpoints';
import { isSameAccount } from 'src/app/services/data-sorage/cache-storage.service';
import { isSameEnvironment } from 'src/app/services/environment-url';
import { SessionStore } from 'src/app/services/session-store';

/** What a search for records needs to know about their table. */
export interface RecordTable {
  logicalName: string;
  /** The display name, or the logical name when the table has none. */
  label: string;
  entitySetName: string;
  idColumn: string;
  /** Empty when the records of the table have no name. */
  nameColumn: string;
}

export interface DataverseRecord {
  /** Lower case, with hyphens, no braces. */
  id: string;
  name: string;
  createdOn?: string;
}

export interface RecordPage {
  records: DataverseRecord[];
  /** The table has more matching records than the page holds. */
  more: boolean;
}

export interface NamedRecord {
  name: string;
  table: RecordTable;
}

/** A record whose name is wanted. */
export interface RecordReference {
  id: string;
  /** The `uitype` of the query. Dataverse ignores it, so it counts only when it is one of the tables of the column. */
  uitype?: string;
}

export const RECORD_PAGE_SIZE = 50;
/** A GET address is limited to 32 KB; a hundred ids take about 6 KB. */
export const NAME_BATCH_SIZE = 100;
/** A column with more tables than this is not asked one table after another for a name. */
export const MAX_TABLES_TO_ASK = 5;

type RecordRow = Record<string, string | null | undefined>;

/**
 * The records of the environment of the tab: search by name and the names of ids. Everything is kept in memory,
 * for one environment and account.
 */
@Injectable()
export class RecordService {
  private readonly httpClient = inject(HttpClient);
  private readonly session = inject(SessionStore);

  /** By environment, table and id; null when the table has no record with the id. */
  private names = new Map<string, string | null>();
  private tablesById = new Map<string, string>();
  private tablesByColumn = new Map<string, string>();

  constructor() {
    this.session.environment$.pipe(pairwise(), takeUntilDestroyed()).subscribe(([previous, next]) => {
      if (previous && (!next || !isSameEnvironment(previous, next))) {
        this.forget();
      }
    });
    this.session.account$.pipe(pairwise(), takeUntilDestroyed()).subscribe(([previous, next]) => {
      if (!isSameAccount(previous, next)) {
        this.forget();
      }
    });
  }

  /** The table that was last chosen for the column, while the tab is open. */
  lastTableOf(column: string): string | undefined {
    return this.tablesByColumn.get(column);
  }

  rememberTable(column: string, table: string): void {
    this.tablesByColumn.set(column, table);
  }

  /** A record the user picked: its table is known from now on. */
  remember(column: string, table: RecordTable, record: DataverseRecord): void {
    this.tablesById.set(record.id, table.logicalName);
    this.rememberTable(column, table.logicalName);
    this.keep(this.names, table, record.id, record.name);
  }

  /**
   * The first page of the records of a table, by name. A term finds the text anywhere in the name; a term that is
   * a record id finds that record. A table without a name column can be searched by id only.
   */
  search(table: RecordTable, { term = '', id, createdOn }: { term?: string; id?: string; createdOn: boolean }): Observable<RecordPage> {
    return defer(() => {
      const names = this.names;
      const filter = id ? `${table.idColumn} eq ${id}` : term ? containsFilter(table.nameColumn, term) : '';
      const columns = [table.idColumn, table.nameColumn, createdOn ? 'createdon' : ''].filter(Boolean);

      return this.get(table, columns, filter, table.nameColumn, RECORD_PAGE_SIZE + 1).pipe(
        map((rows): RecordPage => {
          const records = rows.slice(0, RECORD_PAGE_SIZE).map(row => toRecord(table, row));
          records.forEach(record => this.keep(names, table, record.id, record.name));
          return { records, more: rows.length > RECORD_PAGE_SIZE };
        })
      );
    });
  }

  /**
   * The names that can be found for the records, by id. Emits what is known at once and again with each answer.
   * A record without an answer (no access, no network, not found) is not in the map.
   */
  namesOf(tables: readonly RecordTable[], records: readonly RecordReference[]): Observable<ReadonlyMap<string, NamedRecord>> {
    return defer(() => {
      const names = this.names;
      const found = new Map<string, NamedRecord>();
      const wanted = new Map<RecordTable, string[]>();

      for (const { id, uitype } of records) {
        for (const table of this.candidates(tables, id, uitype)) {
          const known = names.get(this.key(table, id));
          if (known !== undefined) {
            if (known !== null) {
              found.set(id, { name: known, table });
            }
          } else if (table.nameColumn) {
            const ids = wanted.get(table) ?? [];
            if (!ids.includes(id)) {
              wanted.set(table, [...ids, id]);
            }
          }
        }
      }

      const requests = [...wanted].flatMap(([table, ids]) =>
        batches(ids.filter(id => !found.has(id))).map(batch => this.load(names, table, batch)));

      return merge(...requests).pipe(
        scan((all, answer) => new Map([...all, ...answer]), found),
        startWith(found)
      );
    });
  }

  private load(names: Map<string, string | null>, table: RecordTable, ids: string[]): Observable<Map<string, NamedRecord>> {
    const filter = ids.map(id => `${table.idColumn} eq ${id}`).join(' or ');

    return this.get(table, [table.idColumn, table.nameColumn], filter).pipe(
      tap(rows => {
        ids.forEach(id => this.keep(names, table, id, null));
        rows.map(row => toRecord(table, row)).forEach(record => this.keep(names, table, record.id, record.name));
      }),
      map(rows => new Map(rows.map(row => toRecord(table, row)).map(record => [record.id, { name: record.name, table }]))),
      // A name is extra: without it the id stays, and nothing is said
      catchError(() => of(new Map<string, NamedRecord>()))
    );
  }

  /** The tables to look for a record in: the one that is known for it, else all of them when they are few. */
  private candidates(tables: readonly RecordTable[], id: string, uitype: string | undefined): readonly RecordTable[] {
    for (const name of [uitype, this.tablesById.get(id)]) {
      const table = name && tables.find(candidate => candidate.logicalName.toLowerCase() === name.toLowerCase());
      if (table) {
        return [table];
      }
    }
    return tables.length <= MAX_TABLES_TO_ASK ? tables : [];
  }

  private get(table: RecordTable, columns: string[], filter: string, orderBy?: string, top?: number): Observable<RecordRow[]> {
    const environment = this.session.environment;
    if (!environment) {
      return of([]);
    }

    const query = [
      `$select=${columns.join(',')}`,
      filter && `$filter=${filter}`,
      orderBy && `$orderby=${orderBy}`,
      top && `$top=${top}`
    ].filter(Boolean).join('&');

    return this.httpClient.get<{ value: RecordRow[] }>(API_ENDPOINTS.records.getResourceUrl(environment.url, table.entitySetName, query))
      .pipe(map(response => response.value));
  }

  private keep(names: Map<string, string | null>, table: RecordTable, id: string, name: string | null): void {
    names.set(this.key(table, id), name);
  }

  private key(table: RecordTable, id: string): string {
    return `${this.session.environment?.url}|${table.logicalName}|${id}`;
  }

  // New maps, not cleared ones: an answer that comes late writes into the map of its request
  private forget(): void {
    this.names = new Map();
    this.tablesById = new Map();
    this.tablesByColumn = new Map();
  }
}

/**
 * `contains` reads `%`, `_` and `[` as a pattern. The user looks for the text as typed, so each of them is put
 * in brackets. A quote is doubled, as in every OData string.
 */
export function containsFilter(column: string, term: string): string {
  const literal = term.replace(/[[%_]/g, '[$&]').replace(/'/g, "''");
  return `contains(${column},'${encodeURIComponent(literal)}')`;
}

function toRecord(table: RecordTable, row: RecordRow): DataverseRecord {
  const createdOn = row['createdon'];
  return { id: String(row[table.idColumn]).toLowerCase(), name: (table.nameColumn && row[table.nameColumn]) || '', ...(createdOn && { createdOn }) };
}

function batches<T>(items: T[]): T[][] {
  return Array.from({ length: Math.ceil(items.length / NAME_BATCH_SIZE) }, (_, index) => items.slice(index * NAME_BATCH_SIZE, (index + 1) * NAME_BATCH_SIZE));
}
