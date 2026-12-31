import { Injectable, NgZone, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Observable, Subject, of, defer, switchMap, catchError, BehaviorSubject, map, startWith, take, takeUntil, tap, throwIfEmpty, filter, merge, forkJoin, repeat, takeWhile, concatMap } from 'rxjs';
import { afterPaint } from './after-paint';
import { forEachInSlices } from './for-each-in-slices';
import { API_ENDPOINTS } from 'src/app/config/api-endpoints';
import { HttpClient, HttpErrorResponse, HttpHeaders } from '@angular/common/http';
import { QueryStore } from '../store/query-store';
import { AttributeEntityService } from './entity-services/attribute-entity.service';
import { EntityEntityService } from './entity-services/entity-entity.service';
import { MetadataSnapshotService } from './metadata-snapshot.service';
import { entitySetNameOf } from '../core/entity-set-name';
import { ModelNode, attributeValue } from '../core/model-node';
import { AttributeModel } from 'src/app/models/incoming/attrubute/attribute-model';
import { ErrorDialogService } from 'src/app/services/error-dialog.service';
import { ColumnPlan, buildColumnPlan } from './result-table/column-plan';
import { buildColumnPlanFromText } from './result-table/column-plan-from-text';
import { EntityMetadata, RowData, addPropertyNames, entitiesNeedingMetadata, shapeResult } from './result-table/shape-result';
import { SessionStore } from 'src/app/services/session-store';
import { MAX_REQUEST_URL_LENGTH, asksForTotalRecordCount, getPageableQueryPage, readEntityName, readPagingCookie, sanitizeForTransmission, withFirstPage, withPage } from './fetch-xml-request';
import { RequestNotSentError } from 'src/app/models/request-not-sent-error';

interface FetchXmlQueryOptions {
  maxPageSize?: number;
  includeAnnotations?: boolean;
  timeout?: number;
  includeFieldTypes?: boolean;
  includeLinkedEntities?: boolean;
}

/** Load all pauses each time the number of loaded rows passes a multiple of this one */
export const LOAD_ALL_PAUSE_ROWS = 50000;
/** Without a paging cookie Dataverse gives at most this many rows (Microsoft documentation, "simple paging") */
export const SIMPLE_PAGING_LIMIT = 50000;

export interface HeaderMetadata {
  displayName: string;
  logicalName: string;
  type: string | undefined;
  /** The same for one column of a query in every answer; the key of the column stands in without it */
  id?: string;
}

export interface MatTableRawData {
  header: { [key: string]: HeaderMetadata };
  /** The logical name of the table of the query */
  entityName?: string;
  /** Equal for two results whose queries ask for the same columns */
  columnSet?: string;
  rows: RowData[];
  __original_data?: any[];
}

/** What is needed to request the next page and to shape it like the pages before it. */
export interface QueryContinuation {
  /** The FetchXML of the first request */
  readonly xml: string;
  readonly entitySetName: string;
  /** The environment of the first page; no page is requested from any other one */
  readonly environmentUrl: string;
  /** Read for the first page from the query tree or the text: either may have been edited since */
  readonly columnPlan: ColumnPlan;
  readonly nextPage: number;
  readonly pagingCookie: string | null;
  /** The rows of all received pages. While Load all runs it can hold more rows than the result */
  readonly receivedRows: any[];
  /** Attribute names and types of the columns: rows can be shaped with them without another request */
  readonly metadata: EntityMetadata;
  /** The response of the last received page; the raw result shows it with the rows of all pages */
  readonly lastResponse: DataverseExecuteXmlResponse;
}

/** What Dataverse counted for the first page. `count` is null when the limit was exceeded and the number is unknown. */
export interface TotalRecordCount {
  readonly count: number | null;
  readonly limitExceeded: boolean;
}

export interface RowsState {
  status: 'rows';
  result: MatTableRawData;
  /** The same for all states of one execution, so that loaded pages can be told from a new result */
  executionId?: number;
  /** Set only when the sent query asked for the count and the first page carried it */
  totalRecordCount?: TotalRecordCount;
  /** Set while Dataverse has more rows than were received */
  continuation?: QueryContinuation;
  /** The time from sending to the answer, added up over the requests of the received rows */
  queryTimeMs?: number;
  isLoadingMore?: boolean;
  isLoadingAll?: boolean;
  /** Load all has its last page and is about to shape the rows: there is nothing left to stop */
  isAssembling?: boolean;
  /** Load all stopped by itself after many rows; the next press goes on */
  isPaused?: boolean;
  /** The user stopped the loading of more rows */
  isStopped?: boolean;
  /** There is no paging cookie and the limit of such paging is reached: rows may be missing */
  isCutOff?: boolean;
  /** The last attempt to load more rows failed; the rows received before it are kept */
  loadMoreError?: { message: string; code?: string };
}

type RowsWithContinuation = RowsState & { continuation: QueryContinuation };

/** The single state of the latest query execution; the result table renders from it. */
export type ExecutionState =
  | { status: 'idle' }
  | { status: 'loading' }
  /** The user stopped the first request: there are no rows */
  | { status: 'stopped' }
  | RowsState
  | { status: 'empty' }
  | { status: 'requestError'; message: string; code?: string }
  | { status: 'processingError'; message: string };

/** Where the entity set and the result columns of an execution come from: the query tree or the text itself. */
interface ExecutionSource {
  /** Emits once. Null or an error when the query names no entity that can be requested */
  entitySetName(): Observable<string | null>;
  columnPlan(): ColumnPlan;
}

type ExecutionRequest =
  | { kind: 'execute'; xml: string; source: ExecutionSource }
  | { kind: 'loadMore' | 'loadAll'; rows: RowsWithContinuation }
  | { kind: 'stop' };

interface ReceivedPage {
  response: DataverseExecuteXmlResponse;
  durationMs: number;
}

/** How Load all is over: whether Dataverse has more rows, and what to say once the rows are shown */
type LoadAllEnd = Pick<RowsState, 'isPaused' | 'isStopped' | 'isCutOff' | 'loadMoreError'> & { hasMore: boolean };

interface LoadAllStep {
  loading: RowsWithContinuation;
  end?: LoadAllEnd;
}

/** Whether this execution is still at work */
export function isRunning(state: ExecutionState): boolean {
  return state.status === 'loading' || (state.status === 'rows' && (!!state.isLoadingMore || !!state.isLoadingAll));
}

export function canStop(state: ExecutionState): boolean {
  return isRunning(state) && !(state.status === 'rows' && state.isAssembling);
}

function isAtSimplePagingLimit(pagingCookie: string | null, rowCount: number): boolean {
  return pagingCookie === null && rowCount >= SIMPLE_PAGING_LIMIT;
}

// Define an interface for the Dataverse response
export interface DataverseExecuteXmlResponse {
  statusCode?: number;
  headers?: any;
  body?: {
    value: any[];
    'odata.metadata'?: string;
    'odata.nextLink'?: string;
  };
  // Add direct properties to support both response formats
  value?: any[];
  '@odata.context'?: string;
  '@Microsoft.Dynamics.CRM.totalrecordcount'?: number;
  '@Microsoft.Dynamics.CRM.totalrecordcountlimitexceeded'?: boolean;
  '@Microsoft.Dynamics.CRM.globalmetadataversion'?: string;
  '@Microsoft.Dynamics.CRM.morerecords'?: boolean;
  '@Microsoft.Dynamics.CRM.fetchxmlpagingcookie'?: string;
}

/**
 * The count of the first page. Read only when the query that was sent asked for it: the query in the editor
 * may have changed since. Dataverse answers -1 when the limit of 5000 is exceeded.
 */
function readTotalRecordCount(response: DataverseExecuteXmlResponse, sentXml: string): TotalRecordCount | undefined {
  const count = response['@Microsoft.Dynamics.CRM.totalrecordcount'];

  if (!asksForTotalRecordCount(sentXml) || typeof count !== 'number') {
    return undefined;
  }

  const limitExceeded = response['@Microsoft.Dynamics.CRM.totalrecordcountlimitexceeded'] === true || count < 0;

  return { count: limitExceeded ? null : count, limitExceeded };
}

@Injectable()
export class XmlExecutorService {
  private readonly httpClient = inject(HttpClient);
  private readonly entityEntityService = inject(EntityEntityService);
  private readonly metadata = inject(MetadataSnapshotService);
  private readonly store = inject(QueryStore);
  private readonly zone = inject(NgZone);
  private rawDataverseResultSubject = new BehaviorSubject<DataverseExecuteXmlResponse | null>(null);

  private readonly executionRequests$ = new Subject<ExecutionRequest>();
  private readonly executionState = new BehaviorSubject<ExecutionState>({ status: 'idle' });
  public readonly state$: Observable<ExecutionState> = this.executionState.asObservable();
  private lastExecutionId = 0;
  /** A field, so that a test can pause without tens of thousands of rows */
  private pauseEveryRows = LOAD_ALL_PAUSE_ROWS;
  /** A field, so that a test can decide when the screen is drawn */
  private afterPaint = afterPaint;

  constructor(
    private attributeEntityService: AttributeEntityService,
    private errorDialogService: ErrorDialogService,
    private session: SessionStore
  ) {
    // switchMap: a new request, Stop included, cancels whatever the previous one still has in flight
    this.executionRequests$
      .pipe(switchMap(request => this.run(request)),
        // A closed tab drops the request that is still in flight
        takeUntilDestroyed())
      .subscribe(state => this.executionState.next(state));
  }

  private run(request: ExecutionRequest): Observable<ExecutionState> {
    switch (request.kind) {
      case 'execute': return this.runExecution(request.xml, request.source);
      case 'loadMore': return this.runLoadMore(request.rows);
      case 'loadAll': return this.runLoadAll(request.rows);
      case 'stop': return this.runStop();
    }
  }

  getRawDataverseRawResult(): BehaviorSubject<DataverseExecuteXmlResponse | null> {
    return this.rawDataverseResultSubject;
  }

  /** Starts a query execution of a tree and its text. The outcome is published on state$. */
  execute(xml: string, tree: ModelNode): void {
    this.executionRequests$.next({ kind: 'execute', xml, source: this.treeSource(tree) });
  }

  /**
   * Starts an execution of FetchXML text as it is, without the query tree. Only the entity name is read from
   * the text, for the URL; Dataverse checks the rest. The outcome is published on state$.
   */
  executeText(xml: string): void {
    this.executionRequests$.next({ kind: 'execute', xml, source: this.textSource(xml) });
  }

  private treeSource(tree: ModelNode): ExecutionSource {
    const entitySetName = entitySetNameOf(tree, this.metadata.current);

    return {
      entitySetName: () => of(entitySetName),
      columnPlan: () => buildColumnPlan(tree)
    };
  }

  private textSource(xml: string): ExecutionSource {
    const entityName = readEntityName(xml);

    return {
      entitySetName: () => {
        if (!entityName) {
          throw new Error('The query has no <entity> element with a name, so the request cannot be addressed');
        }

        return this.entityEntityService.getEntities().pipe(
          take(1),
          map(entities => {
            const entitySetName = entities.find(entity => entity.logicalName === entityName)?.entitySetName;

            if (!entitySetName) {
              throw new Error(`The entity "${entityName}" was not found in this environment`);
            }

            return entitySetName;
          })
        );
      },
      columnPlan: () => buildColumnPlanFromText(xml, entityName)
    };
  }

  /**
   * Requests the next page of the shown result and appends its rows. Does nothing when there is no
   * next page, a request is already on its way or another environment is active.
   */
  loadMore(): void {
    this.requestRows('loadMore');
  }

  /** Like loadMore, but page after page, until there is no next one or so many rows that it pauses */
  loadAll(): void {
    this.requestRows('loadAll');
  }

  /** Cancels the request on its way; the rows of the pages received so far stay */
  stop(): void {
    if (canStop(this.executionState.value)) {
      this.executionRequests$.next({ kind: 'stop' });
    }
  }

  private requestRows(kind: 'loadMore' | 'loadAll'): void {
    const state = this.executionState.value;

    if (state.status !== 'rows' || !state.continuation || isRunning(state)
      || this.session.environment?.url !== state.continuation.environmentUrl) {
      return;
    }

    const rows: RowsWithContinuation = {
      ...state, continuation: state.continuation,
      isLoadingMore: false, isPaused: false, isStopped: false, isCutOff: false, loadMoreError: undefined
    };
    this.executionRequests$.next({ kind, rows });
  }

  /**
   * Emits 'loading' and then one final state. Never errors, so the pipeline stays alive. A change of
   * the environment while the first page is requested or processed cancels the execution and returns
   * the panel to the empty state: the answer would belong to an environment the user has left.
   */
  private runExecution(xml: string, source: ExecutionSource): Observable<ExecutionState> {
    // Both are subscribed together, so they compare with the environment the execution started in
    const environmentChanged$ = defer(() => {
      const startedIn = this.session.environment?.url;
      return this.session.environment$.pipe(filter(environment => environment?.url !== startedIn));
    });
    const finished$ = new Subject<void>();

    return merge(
      this.executeFirstPage(xml, source).pipe(
        tap({ complete: () => finished$.next() }),
        takeUntil(environmentChanged$)
      ),
      // Only while the execution runs: a result that is shown stays when the environment changes
      environmentChanged$.pipe(take(1), map((): ExecutionState => ({ status: 'idle' })), takeUntil(finished$))
    );
  }

  private executeFirstPage(xml: string, source: ExecutionSource): Observable<ExecutionState> {
    const executionId = ++this.lastExecutionId;
    let entitySetName: string | null = null;

    return defer(() => {
      // Read once: a later environment change must not re-send this query
      const environmentUrl = this.session.environment?.url;

      // First of all checks: without an environment the entity set name is unknown too. Not an error
      // to report in a dialog, the result panel says what to do
      if (!environmentUrl) {
        return of<ExecutionState>({ status: 'requestError', message: 'Connect to an environment to run the query' });
      }

      if (!xml) {
        throw new Error('XML and entity information are required. Please ensure you have a valid query with entity information before executing');
      }

      // only the request gets the page attribute, the query in the editor stays as it is
      const sentXml = withFirstPage(sanitizeForTransmission(xml));

      return defer(() => source.entitySetName()).pipe(
        switchMap(resolvedEntitySetName => {
          entitySetName = resolvedEntitySetName;
          return this.requestTimed(sentXml, entitySetName, environmentUrl);
        }),
        switchMap(({ response, durationMs }) => {
          this.rawDataverseResultSubject.next({ ...response });
          const data = response?.value || [];

          if (!data.length) {
            return of<ExecutionState>({ status: 'empty' });
          }

          // read inside defer, so that a broken query tree is a processing error
          let columnPlan: ColumnPlan;

          return defer(() => {
            columnPlan = source.columnPlan();
            return this.processRows(data, columnPlan, environmentUrl);
          }).pipe(
            map(({ result, metadata }): ExecutionState => ({
              status: 'rows',
              result,
              executionId,
              queryTimeMs: durationMs,
              totalRecordCount: readTotalRecordCount(response, sentXml),
              continuation: this.buildContinuation(response, getPageableQueryPage(sentXml), {
                xml: sentXml, entitySetName: entitySetName!, environmentUrl, columnPlan, receivedRows: data, metadata,
                lastResponse: response
              })
            })),
            catchError(error => of(this.reportProcessingError(error, data.length)))
          );
        })
      );
    }).pipe(
      catchError(error => of(this.reportRequestError(error, entitySetName))),
      startWith<ExecutionState>({ status: 'loading' })
    );
  }

  /**
   * Emits the shown rows marked as loading and then the rows with the next page appended. A change
   * of the environment cancels the request and leaves the rows as they were.
   */
  private runLoadMore(previous: RowsWithContinuation): Observable<ExecutionState> {
    const { continuation } = previous;

    const nextRows$ = defer(() => this.requestNextPage(continuation)).pipe(
      switchMap(page => this.appendPage(previous, page)),
      catchError(error => {
        const { message, code } = this.reportRequestError(error, continuation.entitySetName);
        const isCutOff = isAtSimplePagingLimit(continuation.pagingCookie, continuation.receivedRows.length);
        return of<ExecutionState>({ ...previous, isCutOff, loadMoreError: { message, code } });
      })
    );

    return merge(this.environmentLeft(continuation).pipe(map((): ExecutionState => previous)), nextRows$).pipe(
      take(1),
      startWith<ExecutionState>({ ...previous, isLoadingMore: true })
    );
  }

  /**
   * Requests page after page. The pages are collected and only counted; the rows are shaped once, when
   * the loading ends: shaping them after every page would take longer with every page.
   */
  private runLoadAll(previous: RowsWithContinuation): Observable<ExecutionState> {
    const { continuation } = previous;
    // a list of its own: pages are added to it, and the rows of earlier states stay as they are
    let loading: RowsWithContinuation = {
      ...previous, isLoadingAll: true, continuation: { ...continuation, receivedRows: [...continuation.receivedRows] }
    };

    const pages$ = defer(() => this.requestNextPage(loading.continuation)).pipe(
      map(page => this.receivePage(loading, page)),
      tap(step => loading = step.loading),
      repeat()
    );
    const environmentLeft$ = this.environmentLeft(continuation).pipe(
      map((): LoadAllStep => ({ loading, end: { hasMore: true } })));

    return merge(environmentLeft$, pages$).pipe(
      catchError(error => {
        const { message, code } = this.reportRequestError(error, continuation.entitySetName);
        const isCutOff = isAtSimplePagingLimit(loading.continuation.pagingCookie, loading.continuation.receivedRows.length);
        return of<LoadAllStep>({ loading, end: { hasMore: true, isCutOff, loadMoreError: { message, code } } });
      }),
      // the end lets go of the request and the environment: the received rows are shown whatever happens to them
      takeWhile(step => !step.end, true),
      concatMap(step => step.end ? this.showReceived(step.loading, step.end) : of<RowsState>(step.loading)),
      startWith<RowsState>(loading)
    );
  }

  private receivePage(loading: RowsWithContinuation, { response, durationMs }: ReceivedPage): LoadAllStep {
    const { continuation } = loading;
    const rows = continuation.receivedRows;
    const countBefore = rows.length;
    const page = response?.value || [];
    for (const row of page) {
      rows.push(row);
    }

    const next = page.length
      ? this.buildContinuation(response, continuation.nextPage, { ...continuation, lastResponse: response })
      : undefined;
    const received = { ...loading, queryTimeMs: (loading.queryTimeMs ?? 0) + durationMs };

    if (!next) {
      const isCutOff = isAtSimplePagingLimit(continuation.pagingCookie, rows.length);
      return {
        loading: { ...received, continuation: { ...continuation, lastResponse: response } },
        end: { hasMore: false, isCutOff }
      };
    }

    const passedPauseRows = Math.floor(rows.length / this.pauseEveryRows) > Math.floor(countBefore / this.pauseEveryRows);
    return {
      loading: { ...received, continuation: next },
      end: passedPauseRows ? { hasMore: true, isPaused: true } : undefined
    };
  }

  /**
   * Ends Load all, however it ends: the rows received so far are shaped, once. That takes a while for a large result,
   * so the screen is first told the final count and that there is nothing to stop, and the work is cut into slices.
   * A new execution cancels it.
   */
  private showReceived(loading: RowsWithContinuation, { hasMore, ...outcome }: LoadAllEnd): Observable<RowsState> {
    const { continuation } = loading;
    const ended: RowsState = {
      ...loading, ...outcome, isLoadingAll: false, continuation: hasMore ? continuation : undefined
    };
    const newRows = continuation.receivedRows.length - loading.result.rows.length;

    if (!newRows) {
      return of(ended);
    }

    return this.afterPaint().pipe(
      switchMap(() => this.shapeReceivedRows(continuation)),
      map((result): RowsState => {
        this.rawDataverseResultSubject.next({ ...continuation.lastResponse, value: continuation.receivedRows });
        return { ...ended, result };
      }),
      catchError(error => {
        const { message } = this.reportProcessingError(error, newRows);
        return of<RowsState>({ ...ended, continuation, loadMoreError: { message } });
      }),
      startWith<RowsState>({ ...loading, isAssembling: true })
    );
  }

  /** Reading the property names of all the rows is what takes long, so only that is done in slices */
  private shapeReceivedRows({ receivedRows, columnPlan, metadata, environmentUrl }: QueryContinuation): Observable<MatTableRawData> {
    const propertyNames = new Set<string>();

    return forEachInSlices(receivedRows, row => addPropertyNames(propertyNames, row), this.zone).pipe(
      map(() => shapeResult(receivedRows, columnPlan, metadata, environmentUrl, propertyNames))
    );
  }

  private runStop(): Observable<ExecutionState> {
    const state = this.executionState.value;

    if (state.status !== 'rows') {
      // the raw result must not keep the answer of an earlier query next to "Query stopped"
      this.rawDataverseResultSubject.next(null);
      return of<ExecutionState>({ status: 'stopped' });
    }

    return state.isLoadingAll
      ? this.showReceived(state as RowsWithContinuation, { hasMore: true, isStopped: true })
      : of<ExecutionState>({ ...state, isLoadingMore: false, isStopped: true });
  }

  /** Emits when another environment than the one of the rows becomes active */
  private environmentLeft({ environmentUrl }: QueryContinuation): Observable<unknown> {
    return this.session.environment$.pipe(filter(environment => environment?.url !== environmentUrl));
  }

  /** Shapes all received rows together, the way one response of that size would be shaped. */
  private appendPage(previous: RowsWithContinuation, { response, durationMs }: ReceivedPage): Observable<ExecutionState> {
    const { continuation } = previous;
    const page = response?.value || [];
    const queryTimeMs = (previous.queryTimeMs ?? 0) + durationMs;

    if (!page.length) {
      const isCutOff = isAtSimplePagingLimit(continuation.pagingCookie, continuation.receivedRows.length);
      return of<ExecutionState>({ ...previous, queryTimeMs, isCutOff, continuation: undefined });
    }

    const receivedRows = continuation.receivedRows.concat(page);

    return this.processRows(receivedRows, continuation.columnPlan, continuation.environmentUrl).pipe(
      map(({ result, metadata }): ExecutionState => {
        // The raw result panel shows one response holding the rows of all pages
        this.rawDataverseResultSubject.next({ ...response, value: receivedRows });
        const next = this.buildContinuation(response, continuation.nextPage,
          { ...continuation, receivedRows, metadata, lastResponse: response });

        return {
          ...previous,
          result,
          queryTimeMs,
          continuation: next,
          isCutOff: !next && isAtSimplePagingLimit(continuation.pagingCookie, receivedRows.length)
        };
      }),
      catchError(error => {
        const { message } = this.reportProcessingError(error, page.length);
        return of<ExecutionState>({ ...previous, loadMoreError: { message } });
      })
    );
  }

  /** Undefined when there is nothing more to load. */
  private buildContinuation(
    response: DataverseExecuteXmlResponse,
    receivedPage: number | null,
    query: Omit<QueryContinuation, 'nextPage' | 'pagingCookie'>
  ): QueryContinuation | undefined {
    if (receivedPage === null || !response['@Microsoft.Dynamics.CRM.morerecords']) {
      return undefined;
    }

    return {
      ...query,
      nextPage: receivedPage + 1,
      pagingCookie: readPagingCookie(response['@Microsoft.Dynamics.CRM.fetchxmlpagingcookie'])
    };
  }

  private processRows(data: any[], columnPlan: ColumnPlan, environmentUrl: string): Observable<{ result: MatTableRawData; metadata: EntityMetadata }> {
    return defer(() => this.loadMetadata(columnPlan)).pipe(
      // The metadata stream stays open and follows environment changes
      take(1),
      throwIfEmpty(() => new Error('The attribute metadata completed without a result')),
      map(metadata => ({ result: shapeResult(data, columnPlan, metadata, environmentUrl), metadata }))
    );
  }

  /** Attribute names and types for the columns. An entity whose metadata fails to load has none. */
  private loadMetadata(columnPlan: ColumnPlan): Observable<EntityMetadata> {
    if (!columnPlan?.entities.length) {
      throw new Error('The query tree has no primary entity to map the result columns to');
    }

    return forkJoin(entitiesNeedingMetadata(columnPlan).map(entityName =>
      this.attributeEntityService.getAttributes(entityName).pipe(
        take(1),
        catchError(error => {
          console.error(`Error loading the attributes of entity ${entityName}:`, error);
          return of([] as AttributeModel[]);
        }),
        map(attributes => [entityName, new Map(attributes.map(attribute => [attribute.logicalName, attribute]))] as const)
      ))
    ).pipe(map(entries => new Map(entries)));
  }

  private reportProcessingError(error: any, rowCount: number) {
    console.error('Error processing the query result:', error);
    return {
      status: 'processingError' as const,
      message: `Rows were received (${rowCount}) but could not be displayed`
    };
  }

  private reportRequestError(error: any, entitySetName: string | null) {
    // The message of an HTTP error holds the URL, and the URL holds the query and the paging cookie
    // with values of records: neither is logged
    const logged = error instanceof HttpErrorResponse
      ? `GET ${entitySetName} failed with status ${error.status}`
      : error?.message || 'Unknown error';
    console.error('Error executing XML request:', logged);

    const dataverseError = error?.error?.error;
    const message: string = dataverseError?.message || error?.message || 'Unknown error';

    if (error instanceof RequestNotSentError && error.signInRequired) {
      // The sign-in prompt is already on screen; a second dialog would cover it
    } else if (dataverseError?.message) {
      this.errorDialogService.showHttpError(error);
    } else {
      // No Dataverse body (network failure, request not sent): keep the original text
      this.errorDialogService.showError({
        title: 'Query Execution Error',
        message: 'An error occurred while executing the query',
        details: message
      });
    }

    const code: string = dataverseError?.code;
    return { status: 'requestError' as const, message, code };
  }

  private extractQueryOptions(): FetchXmlQueryOptions {
    const options: FetchXmlQueryOptions = {};

    const { tree } = this.store.state;
    const top = attributeValue(tree, 'top');
    if (top) {
      options.maxPageSize = parseInt(top, 10);
    }

    if (attributeValue(tree, 'name')?.includes('annotation')) {
      options.includeAnnotations = true;
    }
    return options;
  }

  private requestNextPage(continuation: QueryContinuation): Observable<ReceivedPage> {
    return this.requestTimed(
      withPage(continuation.xml, continuation.nextPage, continuation.pagingCookie),
      continuation.entitySetName,
      continuation.environmentUrl
    );
  }

  private requestTimed(xml: string, entitySetName: string | null, environmentUrl: string): Observable<ReceivedPage> {
    return defer(() => {
      const sentAt = performance.now();
      return this.executeRequest(xml, entitySetName, environmentUrl).pipe(
        map(response => ({ response, durationMs: performance.now() - sentAt })));
    });
  }

  private executeRequest(xml: string, entitySetName: string | null, environmentUrl: string): Observable<DataverseExecuteXmlResponse> {
    if (!entitySetName) {
      throw new Error('Entity name is missing or invalid. Please select a valid entity for your query');
    }

    const url = API_ENDPOINTS.execute.getResourceUrl(environmentUrl, entitySetName, encodeURIComponent(xml));
    // measured as sent: the browser escapes some characters that encodeURIComponent leaves as they are
    const urlLength = new URL(url).href.length;

    if (urlLength > MAX_REQUEST_URL_LENGTH) {
      throw new Error(`The query is too long to send: the request URL has ${urlLength} characters, Dataverse accepts up to ${MAX_REQUEST_URL_LENGTH}. Shorten the query, for example the list of values of an "in" condition`);
    }

    const headers = this.buildRequestOptions(this.extractQueryOptions());

    return this.httpClient.get<DataverseExecuteXmlResponse>(url, headers);
  }

  private buildRequestOptions(options: FetchXmlQueryOptions): { headers: HttpHeaders } {
    const preferOptions: string[] = [];

    // Add annotations option
    if (options.includeAnnotations) {
      preferOptions.push('odata.include-annotations="*"');
    } else {
      // Include annotations by default for backward compatibility
      preferOptions.push('odata.include-annotations="*"');
    }
    // Construct headers
    const headers = new HttpHeaders({
      'Prefer': preferOptions.join(',')
    });

    return { headers };
  }
}
