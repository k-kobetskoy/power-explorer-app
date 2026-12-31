import type { Mock, MockedObject } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { HttpTestingController, TestRequest } from '@angular/common/http/testing';
import { HlmDialogService } from '@spartan-ng/helm/dialog';
import { NEVER, Subject, of, take } from 'rxjs';
import { EnvironmentModel } from 'src/app/models/environment-model';
import { SessionStore } from 'src/app/services/session-store';
import { createNode } from '../core/model-node';
import { SLICE_MS } from './for-each-in-slices';
import { provideQueryBuilderTesting } from './query-builder-test-providers';
import { ColumnPlan } from './result-table/column-plan';
import { ExecutionState, RowsState, XmlExecutorService, canStop, isRunning } from './xml-executor.service';

describe('XmlExecutorService: load all, stop and query time', () => {
  const XML = '<fetch><entity name="account" /></fetch>';
  const tree = createNode('1', 'fetch');
  const metadata = {
    value: [{ LogicalName: 'name', DisplayName: { UserLocalizedLabel: { Label: 'Account Name' } }, AttributeType: 'String', IsValidForForm: true }]
  };
  const cookie = '<cookie page="1" />';
  const annotation = `<cookie pagenumber="2" pagingcookie="${encodeURIComponent(encodeURIComponent(cookie))}" istracking="False" />`;
  const rows = (...names: string[]) => ({ value: names.map(name => ({ name })) });
  const moreRows = (...names: string[]) => ({
    ...rows(...names),
    '@Microsoft.Dynamics.CRM.morerecords': true,
    '@Microsoft.Dynamics.CRM.fetchxmlpagingcookie': annotation
  });

  let service: XmlExecutorService;
  let http: HttpTestingController;
  let session: SessionStore;
  let dialog: MockedObject<HlmDialogService>;
  let states: ExecutionState[];
  let now: number;
  let processRows: Mock;
  let shapeReceivedRows: Mock;

  const environment = (host: string) => ({ url: `https://${host}.example.com` }) as EnvironmentModel;
  const isExecute = (url: string) => url.includes('?fetchXml=');
  const executeRequest = (): TestRequest => http.expectOne(request => isExecute(request.url));
  const sentFetch = (request: TestRequest) => new DOMParser()
    .parseFromString(decodeURIComponent(request.request.url.split('?fetchXml=')[1]), 'text/xml').documentElement;
  const pageOf = (request: TestRequest) => sentFetch(request).getAttribute('page');
  const noRequest = () => http.expectNone(request => isExecute(request.url));
  const tick = () => new Promise(resolve => setTimeout(resolve));
  const settle = async () => {
    http.match(request => request.url.includes('/Attributes?')).forEach(r => r.flush(metadata));
    await tick();
  };
  const lastState = () => states[states.length - 1];
  const rowsState = () => lastState() as RowsState;
  const names = () => rowsState().result.rows.map(row => row.attributes.get('name')!.attributeRawValue);
  const receivedNames = () => rowsState().continuation!.receivedRows.map(row => row.name);
  const raw = () => service.getRawDataverseRawResult().value;

  /** Answers the request on its way after the given time */
  const answer = (response: object, milliseconds = 10) => {
    const request = executeRequest();
    now += milliseconds;
    request.flush(response);
  };
  const executeWith = async (response: object, milliseconds = 10) => {
    service.execute(XML, tree);
    answer(response, milliseconds);
    await settle();
  };

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    dialog = {
      open: vi.fn().mockName('HlmDialogService.open').mockReturnValue({ closed$: NEVER })
    } as unknown as MockedObject<HlmDialogService>;
    TestBed.configureTestingModule({
      providers: [...provideQueryBuilderTesting(), { provide: HlmDialogService, useValue: dialog }]
    });

    const columnPlan: ColumnPlan = { aggregate: false, entities: [{ entityName: 'account', alias: null, attributes: [], allAttributes: true }] };
    vi.spyOn(XmlExecutorService.prototype as any, 'treeSource')
      .mockImplementation(() => ({ entitySetName: () => of('accounts'), columnPlan: () => columnPlan }));
    processRows = vi.spyOn(XmlExecutorService.prototype as any, 'processRows') as unknown as Mock;
    shapeReceivedRows = vi.spyOn(XmlExecutorService.prototype as any, 'shapeReceivedRows') as unknown as Mock;
    now = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    vi.spyOn(console, 'error').mockReturnValue(undefined);

    session = TestBed.inject(SessionStore);
    session.setEnvironment(environment('first'));
    service = TestBed.inject(XmlExecutorService);
    // the screen is drawn at once, so a test reads the shown rows without waiting
    (service as any).afterPaint = () => of(null);
    http = TestBed.inject(HttpTestingController);

    states = [];
    service.state$.subscribe(state => states.push(state));
  });

  it('loads page after page to the end and shapes the rows once', async () => {
    await executeWith(moreRows('A'));
    const executionId = rowsState().executionId;
    const firstResult = rowsState().result;
    processRows.mockClear();

    service.loadAll();
    expect(rowsState().isLoadingAll).toBe(true);
    for (const [page, name] of [['2', 'B'], ['3', 'C'], ['4', 'D']]) {
      const request = executeRequest();
      expect(pageOf(request)).toBe(page);
      expect(sentFetch(request).getAttribute('paging-cookie')).toBe(cookie);
      request.flush(moreRows(name));
      // counted at once, shown at the end
      expect(rowsState().result).toBe(firstResult);
      expect(receivedNames()[receivedNames().length - 1]).toBe(name);
      expect(raw()!.value).toEqual([{ name: 'A' }]);
    }
    answer(rows('E'));

    expect(names()).toEqual(['A', 'B', 'C', 'D', 'E']);
    expect(rowsState().isLoadingAll).toBe(false);
    expect(rowsState().continuation).toBeUndefined();
    expect(rowsState().executionId).toBe(executionId);
    expect(raw()!.value).toEqual(['A', 'B', 'C', 'D', 'E'].map(name => ({ name })));
    expect(shapeReceivedRows).toHaveBeenCalledTimes(1);
    expect(processRows).not.toHaveBeenCalled();
    noRequest();
  });

  it('keeps all rows when the last page is empty', async () => {
    await executeWith(moreRows('A'));
    service.loadAll();
    answer(moreRows('B'));
    answer({ value: [] });

    expect(names()).toEqual(['A', 'B']);
    expect(rowsState().continuation).toBeUndefined();
    noRequest();
  });

  it('adds up the time of the requests for the rows', async () => {
    await executeWith(moreRows('A'), 100);
    expect(rowsState().queryTimeMs).toBe(100);
    // the time between presses is not counted
    now += 5000;

    service.loadMore();
    answer(moreRows('B'), 200);
    await settle();
    expect(rowsState().queryTimeMs).toBe(300);

    service.loadAll();
    answer(moreRows('C'), 30);
    expect(rowsState().queryTimeMs).toBe(330);
    answer(rows('D'), 4);
    expect(rowsState().queryTimeMs).toBe(334);
  });

  it('does not count the time of a failed or a stopped page', async () => {
    await executeWith(moreRows('A'), 100);

    service.loadAll();
    const failing = executeRequest();
    now += 500;
    failing.flush(null, { status: 500, statusText: 'Server Error' });
    expect(rowsState().queryTimeMs).toBe(100);

    service.loadMore();
    now += 500;
    service.stop();
    expect(rowsState().queryTimeMs).toBe(100);
  });

  it('stops the first request: no rows, and an empty raw result', async () => {
    await executeWith(rows('A'));
    service.execute(XML, tree);
    const request = executeRequest();

    service.stop();

    expect(request.cancelled).toBe(true);
    expect(lastState()).toEqual({ status: 'stopped' });
    expect(raw()).toBeNull();
    expect(dialog.open).not.toHaveBeenCalled();
  });

  it('does nothing when there is nothing to stop', async () => {
    await executeWith(moreRows('A'));
    const count = states.length;

    service.stop();

    expect(states.length).toBe(count);
  });

  it('stops Load more and continues from the same page', async () => {
    await executeWith(moreRows('A'));
    service.loadMore();
    const request = executeRequest();

    service.stop();

    expect(request.cancelled).toBe(true);
    expect(names()).toEqual(['A']);
    expect(rowsState()).toEqual(expect.objectContaining({ isLoadingMore: false, isStopped: true }));
    expect(rowsState().loadMoreError).toBeUndefined();

    service.loadMore();
    expect(rowsState().isStopped).toBe(false);
    expect(pageOf(executeRequest())).toBe('2');
  });

  it('stops Load all, shows the received pages and continues with the first missing one', async () => {
    await executeWith(moreRows('A'));
    service.loadAll();
    answer(moreRows('B'));
    answer(moreRows('C'));
    const request = executeRequest();

    service.stop();

    expect(request.cancelled).toBe(true);
    expect(names()).toEqual(['A', 'B', 'C']);
    expect(rowsState()).toEqual(expect.objectContaining({ isLoadingAll: false, isStopped: true }));
    expect(raw()!.value!.length).toBe(3);
    expect(shapeReceivedRows).toHaveBeenCalledTimes(1);
    noRequest();

    service.loadAll();
    const next = executeRequest();
    expect(pageOf(next)).toBe('4');
    next.flush(rows('D'));
    expect(names()).toEqual(['A', 'B', 'C', 'D']);
  });

  it('keeps the result as it is when Load all is stopped before a page came', async () => {
    await executeWith(moreRows('A'));
    const firstResult = rowsState().result;
    service.loadAll();

    service.stop();

    expect(rowsState().result).toBe(firstResult);
    expect(shapeReceivedRows).not.toHaveBeenCalled();
  });

  it('keeps the received pages when a page of Load all fails, and continues from it', async () => {
    await executeWith(moreRows('A'));
    service.loadAll();
    answer(moreRows('B'));
    executeRequest().flush({ error: { code: '0x1', message: 'Throttled' } }, { status: 429, statusText: 'Too Many Requests' });

    expect(names()).toEqual(['A', 'B']);
    expect(rowsState().isLoadingAll).toBe(false);
    expect(rowsState().loadMoreError).toEqual({ message: 'Throttled', code: '0x1' });
    expect(dialog.open).toHaveBeenCalledTimes(1);
    noRequest();

    service.loadAll();
    expect(rowsState().loadMoreError).toBeUndefined();
    const retry = executeRequest();
    expect(pageOf(retry)).toBe('3');
    retry.flush(rows('C'));
    expect(names()).toEqual(['A', 'B', 'C']);
  });

  it('pauses each time the rows pass a multiple of the limit, and loads at least one page on the next press', async () => {
    (service as any).pauseEveryRows = 4;
    await executeWith(moreRows('A', 'B', 'C'));

    service.loadAll();
    answer(moreRows('D', 'E', 'F'));

    expect(rowsState()).toEqual(expect.objectContaining({ isPaused: true, isLoadingAll: false }));
    expect(names().length).toBe(6);
    noRequest();

    service.loadAll();
    expect(rowsState().isPaused).toBe(false);
    answer(moreRows('G'));
    expect(rowsState().isPaused).toBeFalsy();
    answer(moreRows('H'));
    expect(rowsState().isPaused).toBe(true);
    expect(names()).toEqual(['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H']);
    noRequest();
  });

  it('does not limit Load more', async () => {
    (service as any).pauseEveryRows = 1;
    await executeWith(moreRows('A'));

    service.loadMore();
    answer(moreRows('B'));
    await settle();

    expect(rowsState().isPaused).toBeFalsy();
  });

  it('ends Load all on an environment change and requests nothing from the environment that was left', async () => {
    await executeWith(moreRows('A'));
    service.loadAll();
    answer(moreRows('B'));
    const request = executeRequest();

    session.setEnvironment(environment('second'));

    expect(request.cancelled).toBe(true);
    expect(names()).toEqual(['A', 'B']);
    expect(rowsState().isLoadingAll).toBe(false);
    expect(rowsState().isStopped).toBeFalsy();
    service.loadAll();
    http.expectNone(() => true);

    session.setEnvironment(environment('first'));
    service.loadAll();
    expect(pageOf(executeRequest())).toBe('3');
  });

  it('replaces Load all with a new execution', async () => {
    await executeWith(moreRows('A'));
    service.loadAll();
    answer(moreRows('B'));
    const request = executeRequest();

    await executeWith(rows('Z'));

    expect(request.cancelled).toBe(true);
    expect(names()).toEqual(['Z']);
    expect(shapeReceivedRows).not.toHaveBeenCalled();
    noRequest();
  });

  it('starts no second request while Load all runs', async () => {
    await executeWith(moreRows('A'));

    service.loadAll();
    service.loadAll();
    service.loadMore();

    expect(http.match(request => isExecute(request.url)).length).toBe(1);
  });

  it('is running during the first request, Load more and Load all only', async () => {
    service.execute(XML, tree);
    expect(isRunning(lastState())).toBe(true);
    answer(moreRows('A'));
    await settle();
    expect(isRunning(lastState())).toBe(false);

    service.loadAll();
    expect(isRunning(lastState())).toBe(true);
    answer(rows('B'));
    expect(isRunning(lastState())).toBe(false);
  });

  describe('without a paging cookie', () => {
    const page = (size: number, more: boolean) => ({
      value: Array.from({ length: size }, () => ({ name: 'A' })),
      '@Microsoft.Dynamics.CRM.morerecords': more
    });

    it('says that rows may be missing when the loading ends at 50,000 rows', async () => {
      await executeWith(page(1, true));
      service.loadAll();
      answer(page(49999, false));

      expect(rowsState().isCutOff).toBe(true);
      expect(names().length).toBe(50000);
    });

    it('says it too when the next page fails at 50,000 rows', async () => {
      // the pause at 50,000 rows would end the run before the next page
      (service as any).pauseEveryRows = Infinity;
      await executeWith(page(1, true));
      service.loadAll();
      answer(page(49999, true));
      executeRequest().flush(null, { status: 500, statusText: 'Server Error' });

      expect(rowsState().isCutOff).toBe(true);
      expect(names().length).toBe(50000);
    });

    it('says nothing below that', async () => {
      await executeWith(page(1, true));
      service.loadAll();
      answer(page(10, false));

      expect(rowsState().isCutOff).toBe(false);
    });

    it('takes the notice back when the next page is tried again', async () => {
      (service as any).pauseEveryRows = Infinity;
      await executeWith(page(1, true));
      service.loadAll();
      answer(page(49999, true));
      executeRequest().flush(null, { status: 500, statusText: 'Server Error' });

      service.loadMore();

      expect(rowsState().isCutOff).toBe(false);
      expect(rowsState().isLoadingMore).toBe(true);
    });
  });

  describe('before the received rows are shaped', () => {
    let screen: Subject<void>;
    const draw = () => screen.next();

    beforeEach(async () => {
      screen = new Subject<void>();
      (service as any).afterPaint = () => screen.pipe(take(1));
      await executeWith(moreRows('A'));
      service.loadAll();
      answer(moreRows('B'));
    });

    const endings: [string, () => void, string[], Partial<RowsState>][] = [
      ['the last page', () => answer(rows('C')), ['A', 'B', 'C'], {}],
      ['a pause', () => {
        (service as any).pauseEveryRows = 3;
        answer(moreRows('C'));
      }, ['A', 'B', 'C'], { isPaused: true }],
      ['Stop', () => service.stop(), ['A', 'B'], { isStopped: true }],
      ['an environment change', () => session.setEnvironment(environment('second')), ['A', 'B'], {}]
    ];

    it.each(endings)('answers %s at once and shows the rows after the screen was drawn', (_, end, expected, outcome) => {
      end();

      expect(rowsState()).toEqual(expect.objectContaining({ isLoadingAll: true, isAssembling: true }));
      expect(rowsState().isStopped).toBeFalsy();
      expect(isRunning(lastState())).toBe(true);
      expect(canStop(lastState())).toBe(false);
      expect(names()).toEqual(['A']);
      expect(receivedNames()).toEqual(expected);
      expect(shapeReceivedRows).not.toHaveBeenCalled();

      draw();

      expect(names()).toEqual(expected);
      expect(rowsState()).toEqual(expect.objectContaining({ isLoadingAll: false, ...outcome }));
      expect(rowsState().isAssembling).toBeFalsy();
      expect(raw()!.value!.length).toBe(expected.length);
      expect(shapeReceivedRows).toHaveBeenCalledTimes(1);
      // the testing backend still lists the request that Stop or the environment change cancelled
      expect(http.match(request => isExecute(request.url)).every(request => request.cancelled)).toBe(true);
    });

    it('takes no press for more rows and no Stop meanwhile', () => {
      answer(rows('C'));
      const count = states.length;

      service.loadAll();
      service.loadMore();
      service.stop();

      expect(states.length).toBe(count);
      noRequest();
    });

    it('keeps the rows when the environment changes meanwhile', () => {
      (service as any).pauseEveryRows = 3;
      answer(moreRows('C'));

      session.setEnvironment(environment('second'));
      draw();

      expect(names()).toEqual(['A', 'B', 'C']);
      expect(rowsState().continuation!.environmentUrl).toBe(environment('first').url);
      http.expectNone(() => true);
    });

    it('drops the shaping when a new query is executed', async () => {
      answer(rows('C'));

      await executeWith(rows('Z'));
      draw();

      expect(screen.observed).toBe(false);
      expect(names()).toEqual(['Z']);
      expect(shapeReceivedRows).not.toHaveBeenCalled();
    });

    it('drops the shaping when the tab is closed', () => {
      answer(rows('C'));

      TestBed.resetTestingModule();

      expect(screen.observed).toBe(false);
      expect(shapeReceivedRows).not.toHaveBeenCalled();
    });

    /** Every row takes a whole slice of its own */
    const slowDown = () => vi.mocked(performance.now).mockImplementation(() => now += SLICE_MS);
    const laterSlices = () => new Promise(resolve => setTimeout(resolve, 20));

    it('shapes many rows in slices and shows them once', async () => {
      answer(rows('C'));
      slowDown();
      const count = states.length;

      draw();

      expect(states.length).toBe(count);
      expect(rowsState().isAssembling).toBe(true);
      await vi.waitFor(() => expect(names()).toEqual(['A', 'B', 'C']));
      expect(states.length).toBe(count + 1);
      expect(rowsState().isAssembling).toBeFalsy();
    });

    it('drops the slices that are left when a new query is executed', async () => {
      answer(rows('C'));
      slowDown();
      draw();

      await executeWith(rows('Z'));
      await laterSlices();

      expect(names()).toEqual(['Z']);
    });

    it('drops the slices that are left when the tab is closed', async () => {
      answer(rows('C'));
      slowDown();
      draw();
      const count = states.length;

      TestBed.resetTestingModule();
      await laterSlices();

      expect(states.length).toBe(count);
      expect(raw()!.value).toEqual([{ name: 'A' }]);
    });
  });
});
