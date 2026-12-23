import { Injectable, inject } from '@angular/core';
import { Observable, Subject, of, defer, switchMap, catchError, BehaviorSubject, map, startWith, take, takeUntil, tap, throwIfEmpty, filter, merge, forkJoin } from 'rxjs';
import { API_ENDPOINTS } from 'src/app/config/api-endpoints';
import { HttpClient, HttpErrorResponse, HttpHeaders } from '@angular/common/http';
import { NodeTreeService } from './node-tree.service';
import { AttributeEntityService } from './entity-services/attribute-entity.service';
import { EntityEntityService } from './entity-services/entity-entity.service';
import { MetadataSnapshotService } from './metadata-snapshot.service';
import { entitySetNameOf } from '../core/entity-set-name';
import { ModelNode } from '../core/model-node';
import { AttributeModel } from 'src/app/models/incoming/attrubute/attribute-model';
import { ErrorDialogService } from 'src/app/services/error-dialog.service';
import { ColumnPlan, buildColumnPlan } from './result-table/column-plan';
import { buildColumnPlanFromText } from './result-table/column-plan-from-text';
import { EntityMetadata, RowData, entitiesNeedingMetadata, shapeResult } from './result-table/shape-result';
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

export interface HeaderMetadata {
  displayName: string;
  logicalName: string;
  type: string | undefined;
}

export interface MatTableRawData {
  header: { [key: string]: HeaderMetadata };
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
  /** The rows of all received pages */
  readonly receivedRows: any[];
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
  isLoadingMore?: boolean;
  /** The last attempt to load more rows failed; the rows received before it are kept */
  loadMoreError?: { message: string; code?: string };
}

type RowsWithContinuation = RowsState & { continuation: QueryContinuation };

/** The single state of the latest query execution; the result table renders from it. */
export type ExecutionState =
  | { status: 'idle' }
  | { status: 'loading' }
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
  | { kind: 'loadMore'; rows: RowsWithContinuation };

// Define an interface for the Dataverse response
interface DataverseExecuteXmlResponse {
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

@Injectable({ providedIn: 'root' })
export class XmlExecutorService {
  private readonly httpClient = inject(HttpClient);
  private readonly entityEntityService = inject(EntityEntityService);
  private readonly metadata = inject(MetadataSnapshotService);
  private rawDataverseResultSubject = new BehaviorSubject<DataverseExecuteXmlResponse | null>(null);

  private readonly executionRequests$ = new Subject<ExecutionRequest>();
  private readonly executionState = new BehaviorSubject<ExecutionState>({ status: 'idle' });
  public readonly state$: Observable<ExecutionState> = this.executionState.asObservable();
  private lastExecutionId = 0;

  constructor(
    private attributeEntityService: AttributeEntityService,
    private nodeTreeService: NodeTreeService,
    private errorDialogService: ErrorDialogService,
    private session: SessionStore
  ) {
    // switchMap: a new execution cancels whatever the previous one still has in flight
    this.executionRequests$
      .pipe(switchMap(request => request.kind === 'execute'
        ? this.runExecution(request.xml, request.source)
        : this.runLoadMore(request.rows)))
      .subscribe(state => this.executionState.next(state));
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
   * next page, a page is already on its way or another environment is active.
   */
  loadMore(): void {
    const state = this.executionState.value;

    if (state.status !== 'rows' || !state.continuation || state.isLoadingMore
      || this.session.environment?.url !== state.continuation.environmentUrl) {
      return;
    }

    this.executionRequests$.next({ kind: 'loadMore', rows: { ...state, continuation: state.continuation } });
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
          return this.executeRequest(sentXml, entitySetName, environmentUrl);
        }),
        switchMap(response => {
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
            map((result): ExecutionState => ({
              status: 'rows',
              result,
              executionId,
              totalRecordCount: readTotalRecordCount(response, sentXml),
              continuation: this.buildContinuation(response, getPageableQueryPage(sentXml), {
                xml: sentXml, entitySetName: entitySetName!, environmentUrl, columnPlan, receivedRows: data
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
  private runLoadMore(shown: RowsWithContinuation): Observable<ExecutionState> {
    const previous: RowsWithContinuation = { ...shown, isLoadingMore: false, loadMoreError: undefined };
    const { continuation } = previous;

    const nextRows$ = defer(() => this.executeRequest(
      withPage(continuation.xml, continuation.nextPage, continuation.pagingCookie),
      continuation.entitySetName,
      continuation.environmentUrl
    )).pipe(
      switchMap(response => this.appendPage(previous, response)),
      catchError(error => {
        const { message, code } = this.reportRequestError(error, continuation.entitySetName);
        return of<ExecutionState>({ ...previous, loadMoreError: { message, code } });
      })
    );

    const environmentChanged$ = this.session.environment$.pipe(
      filter(environment => environment?.url !== continuation.environmentUrl),
      map((): ExecutionState => previous)
    );

    return merge(environmentChanged$, nextRows$).pipe(
      take(1),
      startWith<ExecutionState>({ ...previous, isLoadingMore: true })
    );
  }

  /** Shapes all received rows together, the way one response of that size would be shaped. */
  private appendPage(previous: RowsWithContinuation, response: DataverseExecuteXmlResponse): Observable<ExecutionState> {
    const { continuation } = previous;
    const page = response?.value || [];

    if (!page.length) {
      return of<ExecutionState>({ ...previous, continuation: undefined });
    }

    const receivedRows = continuation.receivedRows.concat(page);

    return this.processRows(receivedRows, continuation.columnPlan, continuation.environmentUrl).pipe(
      map((result): ExecutionState => {
        // The raw result panel shows one response holding the rows of all pages
        this.rawDataverseResultSubject.next({ ...response, value: receivedRows });

        return {
          ...previous,
          result,
          continuation: this.buildContinuation(response, continuation.nextPage, { ...continuation, receivedRows })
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

  private processRows(data: any[], columnPlan: ColumnPlan, environmentUrl: string): Observable<MatTableRawData> {
    return defer(() => this.loadMetadata(columnPlan)).pipe(
      // The metadata stream stays open and follows environment changes
      take(1),
      throwIfEmpty(() => new Error('The attribute metadata completed without a result')),
      map(metadata => shapeResult(data, columnPlan, metadata, environmentUrl))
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

    const fetchNode = this.nodeTreeService.getNodeTree().value.root;
    if (!fetchNode) {
      return options;
    }

    const topAttribute = fetchNode.attributes$.value.find(attr => attr.editorName === 'top');
    if (topAttribute?.value$.value) {
      options.maxPageSize = parseInt(topAttribute.value$.value, 10);
    }

    const hasAnnotations = this.nodeTreeService.getNodeTree().value.root.attributes$.value
      .some(attr => attr.editorName === 'name' && attr.value$.value?.includes('annotation'));

    if (hasAnnotations) {
      options.includeAnnotations = true;
    }
    return options;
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
