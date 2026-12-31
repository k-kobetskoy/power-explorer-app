import type { Mock, MockedObject } from 'vitest';
import { ComponentFixture, TestBed, fakeAsync, flush, tick } from '@angular/core/testing';
import { Component } from '@angular/core';
import { AngularSplitModule } from 'angular-split';
import { BehaviorSubject, Subject } from 'rxjs';
import { ExternalLinkService } from 'src/app/services/external-link.service';
import { provideQueryBuilderTesting } from '../services/query-builder-test-providers';
import { LiveAnnouncer } from '@angular/cdk/a11y';
import { TabActivity } from 'src/app/tabs/tab-activity';
import { ExecutionState, MatTableRawData, QueryContinuation, RowsState, XmlExecutorService } from '../services/xml-executor.service';
import { CellData } from '../services/result-table/shape-result';
import { MAX_NEW_COLUMN_WIDTH } from './column-layout';
import { CUT_OFF_NOTICE, PAUSED_NOTICE, STOPPED_BEFORE_ROWS } from './result-messages';
import { FILTER_ANNOUNCE_DELAY_MS, FILTER_DELAY_MS, ResultTableComponent, SELECTION_ANNOUNCE_DELAY_MS } from './result-table.component';
import { COPIED_MESSAGE_MS } from './copy-feedback';
import { FileService } from 'src/app/services/file.service';
import { CSV_SEPARATOR_STORAGE_KEY, CsvSeparatorService } from 'src/app/services/csv-separator.service';
import { NotificationService } from 'src/app/services/notification.service';

/** A split of its own: in the app one is on screen before the result table is, which decides whose styles come last */
@Component({ imports: [AngularSplitModule], template: '<as-split><as-split-area></as-split-area></as-split>' })
class EarlierSplitComponent { }

describe('ResultTableComponent', () => {
  const link = "https://org.example.com/main.aspx?etn=account&id=1'";
  const result: MatTableRawData = {
    header: { name: { logicalName: 'name', displayName: 'Account Name', type: 'String' } },
    rows: [{
      rowIndex: 0,
      attributes: new Map([['name', { attributeLogicalName: 'name', attributeRawValue: 'Contoso' }]]),
      rowJson: {},
      dataverseRowLink: link
    }]
  };

  let state$: Subject<ExecutionState>;
  let externalLink: MockedObject<ExternalLinkService>;
  let fixture: ComponentFixture<ResultTableComponent>;
  let warn: Mock;

  const text = () => (fixture.nativeElement as HTMLElement).textContent;
  const button = (name: string) => (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('button.' + name);
  const emit = (state: ExecutionState) => {
    state$.next(state);
    fixture.detectChanges();
    flush();
  };

  beforeEach(() => {
    // installed before the first render: angular-split checks its areas as soon as they are created
    warn = vi.spyOn(console, 'warn').mockReturnValue(undefined);
    state$ = new BehaviorSubject<ExecutionState>({ status: 'idle' });
    externalLink = {
      openExternalLink: vi.fn().mockName('ExternalLinkService.openExternalLink')
    } as unknown as MockedObject<ExternalLinkService>;
    TestBed.configureTestingModule({
      imports: [ResultTableComponent],
      providers: [
        ...provideQueryBuilderTesting(),
        { provide: ExternalLinkService, useValue: externalLink },
        { provide: XmlExecutorService, useValue: { state$, getRawDataverseRawResult: () => new BehaviorSubject(null) } }
      ]
    });
    TestBed.createComponent(EarlierSplitComponent).detectChanges();
    fixture = TestBed.createComponent(ResultTableComponent);
    fixture.detectChanges();
  });

  it('gives angular-split a layout it accepts, with the raw panel closed and open', fakeAsync(() => {
    emit({ status: 'rows', result });

    fixture.componentInstance.togglePanel();
    fixture.detectChanges();
    flush();
    fixture.componentInstance.togglePanel();
    fixture.detectChanges();
    flush();

    const splitWarnings = vi.mocked(warn).mock.calls.filter(args => String(args[0]).startsWith('as-split:'));
    expect(splitWarnings).toEqual([]);
  }));

  it('resizes the raw panel when the splitter is dragged, and keeps the header and the footer as wide as the result', fakeAsync(() => {
    const host = fixture.nativeElement as HTMLElement;
    document.body.appendChild(host);
    host.style.height = '600px';
    host.style.width = '1000px';
    // The split animates its sizes; a test reads them right after the drag
    host.style.setProperty('--as-transition-duration', '0s');
    emit({ status: 'rows', result });
    fixture.componentInstance.setRawPanelOpen(true);
    fixture.detectChanges();
    flush();

    // angular-split 20 lays the areas out as a grid; a display of our own on the split makes them as wide as their content
    expect(getComputedStyle(host.querySelector('as-split')!).display).toBe('grid');

    const areas = () => Array.from(host.querySelectorAll<HTMLElement>('as-split-area'));
    const width = (element: Element) => Math.round(element.getBoundingClientRect().width);
    const gutter = host.querySelector<HTMLElement>('.as-split-gutter');
    const box = gutter!.getBoundingClientRect();
    const rawBefore = width(areas()[1]);
    const mouse = (type: string, target: EventTarget, x: number) =>
      target.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: box.top + 20, button: 0 }));

    // The footer is under both frames: it takes the whole width of the view, the table frame the width of its area
    const area = width(areas()[0]);
    expect(width(host.querySelector('.table-footer')!)).toBe(width(host.querySelector('.result-view')!) - 24);
    expect(width(host.querySelector('.table-frame')!)).toBe(area);

    const startX = box.left + box.width / 2;
    mouse('mousedown', gutter!, startX);
    // the first move only starts the drag
    mouse('mousemove', document, startX - 10);
    mouse('mousemove', document, startX - 120);
    mouse('mouseup', document, startX - 120);
    fixture.detectChanges();
    flush();

    expect(width(areas()[1])).toBe(rawBefore + 120);
    expect(width(areas()[0])).toBe(area - 120);
    host.remove();
  }));

  it('opens the record from the row number', fakeAsync(() => {
    emit({ status: 'rows', result });

    (fixture.nativeElement as HTMLElement).querySelector<HTMLAnchorElement>('a.row-number-link')!.click();
    flush();

    expect(externalLink.openExternalLink).toHaveBeenCalledExactlyOnceWith(link);
  }));

  it('shows the columns in the order of the header', fakeAsync(() => {
    const column = (name: string) => ({ logicalName: name, displayName: name, type: 'String' });
    const header = { name: column('name'), createdon: column('createdon'), accountid: column('accountid') };

    emit({ status: 'rows', result: { ...result, header } });

    expect(fixture.componentInstance.displayedColumns()).toEqual(['No.', 'name', 'createdon', 'accountid']);
  }));

  const manyRows = (count: number): MatTableRawData => ({
    header: result.header,
    rows: Array.from({ length: count }, (_, rowIndex) => ({ ...result.rows[0], rowIndex }))
  });

  it('fits the page size to the height of the table without a vertical scroll', fakeAsync(() => {
    const host = fixture.nativeElement as HTMLElement;
    document.body.appendChild(host);
    host.style.height = '600px';
    host.style.width = '900px';

    emit({ status: 'rows', result: manyRows(200), executionId: 1 });
    // The page size is fitted after the first render; the app refreshes the view by itself, the fixture does not
    fixture.detectChanges();

    const component = fixture.componentInstance;
    const scroll = host.querySelector<HTMLElement>('.table-scroll-container');
    const rowHeight = host.querySelector('tr.result-row')!.getBoundingClientRect().height;

    expect(component.pageSize()).toBeGreaterThan(10);
    expect(component.pageSizeOptions()).toContain(component.pageSize());
    expect(host.querySelectorAll('tr.result-row').length).toBe(component.pageSize());
    expect(scroll!.scrollHeight).toBeLessThanOrEqual(scroll!.clientHeight);
    // no room is left for another row
    expect(scroll!.clientHeight - scroll!.scrollHeight).toBeLessThan(rowHeight);
    host.remove();
  }));

  it('keeps the size picked in the paginator for the next results', fakeAsync(() => {
    emit({ status: 'rows', result: manyRows(200), executionId: 1 });
    fixture.componentInstance.onPageChange({ pageIndex: 0, pageSize: 100, length: 200 });

    emit({ status: 'rows', result: manyRows(200), executionId: 2 });

    expect(fixture.componentInstance.pageSize()).toBe(100);
  }));

  it('moves to the next page from the footer', fakeAsync(() => {
    emit({ status: 'rows', result: manyRows(60), executionId: 1 });
    const component = fixture.componentInstance;

    button('next-page')!.click();
    fixture.detectChanges();
    flush();

    expect(component.pageIndex()).toBe(1);
    expect(component.paginatedData()[0].number).toBe(component.pageSize() + 1);
  }));

  it('keeps the first row of the page in view when the page size changes', fakeAsync(() => {
    emit({ status: 'rows', result: manyRows(200), executionId: 1 });
    const component = fixture.componentInstance;
    component.onPageChange({ pageIndex: 3, pageSize: 25, length: 200 });

    component.onPageSizeChange(50);

    // the first row of the old page, number 76, is on page 2 of 50 rows (index 1)
    expect(component.pageSize()).toBe(50);
    expect(component.pageIndex()).toBe(1);
  }));

  it('keeps the current page when rows are appended', fakeAsync(() => {
    const continuation = { environmentUrl: undefined } as unknown as QueryContinuation;
    const first = manyRows(60);
    emit({ status: 'rows', result: first, executionId: 1, continuation });
    expect(text()).toContain('60 rows loaded');

    const component = fixture.componentInstance;
    component.onPageChange({ pageIndex: 1, pageSize: component.pageSize(), length: 60 });
    emit({ status: 'rows', result: first, executionId: 1, continuation, isLoadingMore: true });
    expect(component.pageIndex()).toBe(1);

    emit({ status: 'rows', result: manyRows(120), executionId: 1 });

    expect(component.pageIndex()).toBe(1);
    expect(component.totalRows()).toBe(120);
    expect(text()).not.toContain('rows loaded');
  }));

  it('shows the total record count in the footer', fakeAsync(() => {
    const continuation = { environmentUrl: undefined } as unknown as QueryContinuation;
    emit({ status: 'rows', result: manyRows(60), executionId: 1, continuation, totalRecordCount: { count: 1234, limitExceeded: false } });
    expect(text()).toContain('60 of 1,234 rows loaded');
    expect(button('load-more')).not.toBeNull();

    emit({ status: 'rows', result: manyRows(120), executionId: 1, totalRecordCount: { count: 120, limitExceeded: false } });
    expect(text()).toContain('120 of 120 rows');

    emit({ status: 'rows', result: manyRows(60), executionId: 2, continuation, totalRecordCount: { count: null, limitExceeded: true } });
    expect(text()).toContain('60 of 5,000+ rows loaded');
    expect(text()).not.toContain('-1');

    emit({ status: 'rows', result: manyRows(60), executionId: 3 });
    expect(text()).toContain('60 rows');
    expect(text()).not.toContain('60 of');
  }));

  it('keeps the page, the selected row and the row elements when the format is toggled', fakeAsync(() => {
    const cell = { attributeLogicalName: 'name', attributeRawValue: '1', attributeFormattedValue: 'One' };
    const rows = manyRows(60).rows.map(row => ({ ...row, attributes: new Map([['name', cell]]) }));
    emit({ status: 'rows', result: { header: result.header, rows }, executionId: 1 });
    const component = fixture.componentInstance;
    const rowElements = () => Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('tr.result-row'));
    const nameCell = () => rowElements()[0].querySelectorAll('td')[1].textContent.trim();
    component.onPageChange({ pageIndex: 1, pageSize: 25, length: 60 });
    fixture.detectChanges();
    rowElements()[0].querySelectorAll('td')[1].click();
    fixture.detectChanges();
    const selected = component.selection();
    const before = rowElements();
    expect(nameCell()).toBe('One');

    component.toggleValueFormat();
    fixture.detectChanges();
    flush();

    expect(nameCell()).toBe('1');
    expect(component.pageIndex()).toBe(1);
    expect(component.selection()).toBe(selected);
    expect(component.selectedCount()).toBe(1);
    expect(component.selectedOverflowCell()).toBeNull();
    expect(before[0].getAttribute('data-state')).toBe('selected');
    rowElements().forEach((element, index) => expect(element).toBe(before[index]));
  }));

  it('does not bring previous rows back after an empty result when the format is toggled', fakeAsync(() => {
    emit({ status: 'rows', result });
    expect(text()).toContain('Contoso');

    emit({ status: 'loading' });
    expect(text()).not.toContain('Contoso');

    emit({ status: 'empty' });
    fixture.componentInstance.toggleValueFormat();
    fixture.detectChanges();

    expect(text()).not.toContain('Contoso');
    expect(text()).toContain('No results');
  }));

  it('shows the error message instead of the table or "No results"', fakeAsync(() => {
    emit({ status: 'rows', result });
    emit({ status: 'processingError', message: 'Rows were received (1) but could not be displayed' });
    fixture.componentInstance.toggleValueFormat();
    fixture.detectChanges();

    expect(text()).toContain('could not be displayed');
    expect(text()).not.toContain('Contoso');
    expect(text()).not.toContain('No results');
  }));

  describe('footer', () => {
    const pager = () => ['first-page', 'previous-page', 'next-page', 'last-page'].map(name => button(name));

    it('disables first and previous on the first page, and next and last on the last', fakeAsync(() => {
      emit({ status: 'rows', result: manyRows(60), executionId: 1 });
      const component = fixture.componentInstance;
      component.onPageChange({ pageIndex: 0, pageSize: 25, length: 60 });
      fixture.detectChanges();
      expect(pager().map(element => element!.disabled)).toEqual([true, true, false, false]);
      expect(text()).toContain('Page 1 of 3');

      component.onPageChange({ pageIndex: 2, pageSize: 25, length: 60 });
      fixture.detectChanges();
      expect(pager().map(element => element!.disabled)).toEqual([false, false, true, true]);
      expect(text()).toContain('Page 3 of 3');
    }));

    it('reaches the first and the last page in one click', fakeAsync(() => {
      emit({ status: 'rows', result: manyRows(60), executionId: 1 });
      const component = fixture.componentInstance;
      component.onPageChange({ pageIndex: 1, pageSize: 25, length: 60 });
      fixture.detectChanges();

      button('last-page')!.click();
      expect(component.pageIndex()).toBe(2);
      fixture.detectChanges();
      button('first-page')!.click();
      expect(component.pageIndex()).toBe(0);
      fixture.detectChanges();
      button('next-page')!.click();
      fixture.detectChanges();
      button('previous-page')!.click();
      expect(component.pageIndex()).toBe(0);
    }));

    it('counts the rows, and offers more only while the result is incomplete', fakeAsync(() => {
      emit({ status: 'rows', result: manyRows(60), executionId: 1 });
      expect(text()).toContain('60 rows');
      expect(text()).not.toContain('Load more');
    }));
  });

  describe('loading', () => {
    const incomplete = (received: number) => ({ environmentUrl: undefined, receivedRows: Array(received) }) as unknown as QueryContinuation;
    const element = (selector: string) => (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>(selector);
    const rows = (extra: Partial<RowsState>, count = 60): RowsState =>
      ({ status: 'rows', result: manyRows(count), executionId: 1, continuation: incomplete(count), ...extra });

    it('shows the time of the requests next to the count', fakeAsync(() => {
      emit(rows({ queryTimeMs: 1234 }));

      expect(element('.footer-count')!.textContent).toContain('60 rows loaded');
      expect(element('.query-time')!.textContent).toBe('· Query time 1.2 s');
    }));

    it('counts the received rows while Load all runs, and keeps the table and the page', fakeAsync(() => {
      const first = rows({ queryTimeMs: 100 });
      emit(first);
      const component = fixture.componentInstance;
      component.onPageChange({ pageIndex: 1, pageSize: 25, length: 60 });

      emit({ ...first, isLoadingAll: true, continuation: incomplete(25000), queryTimeMs: 6800 });

      expect(element('.footer-count')!.textContent).toContain('25,000 rows loaded');
      expect(element('.query-time')!.textContent).toContain('6.8 s');
      expect(component.totalRows()).toBe(60);
      expect(component.pageIndex()).toBe(1);
      expect(button('load-more')!.textContent.trim()).toBe('Load more');
      expect(button('load-all')!.textContent.trim()).toBe('Loading…');
      for (const name of ['load-more', 'load-all']) {
        expect(button(name)!.getAttribute('aria-disabled')).toBe('true');
        expect(button(name)!.disabled).toBe(false);
      }
    }));

    it('names the reason when the loading paused or is cut off', fakeAsync(() => {
      emit(rows({ isPaused: true }));
      expect(element('.footer-notice')!.textContent.trim()).toBe(PAUSED_NOTICE);

      emit(rows({ isCutOff: true, continuation: undefined }));
      expect(element('.footer-notice')!.textContent.trim()).toBe(CUT_OFF_NOTICE);

      emit(rows({}));
      expect(element('.footer-notice')).toBeNull();
    }));

    it('says that the query was stopped when there are no rows', fakeAsync(() => {
      emit({ status: 'loading' });
      emit({ status: 'stopped' });

      expect(element('.no-data-message')!.textContent.trim()).toBe(STOPPED_BEFORE_ROWS);
      expect(element('.table-footer')).toBeNull();
    }));

    it('moves the focus of a Load button that goes away to the count', fakeAsync(() => {
      const host = fixture.nativeElement as HTMLElement;
      document.body.appendChild(host);
      emit(rows({}));
      button('load-all')!.focus();

      emit(rows({ continuation: undefined }, 120));
      fixture.detectChanges();

      expect(document.activeElement).toBe(element('.footer-rows'));
      host.remove();
    }));

    it('tells the screen reader how Load all goes, at most once in ten seconds', fakeAsync(() => {
      const announce = vi.spyOn(TestBed.inject(LiveAnnouncer), 'announce').mockResolvedValue(undefined);
      let now = 0;
      vi.spyOn(performance, 'now').mockImplementation(() => now);
      const loading = (received: number) => rows({ isLoadingAll: true, continuation: incomplete(received) });
      const said = () => announce.mock.calls.map(call => call[0]);
      emit(rows({}));

      emit(loading(60));
      now = 9000;
      emit(loading(5000));
      now = 10000;
      emit(loading(25000));
      now = 11000;
      emit(rows({ continuation: undefined }, 120));

      expect(said()).toEqual(['Loading all rows', '25,000 rows loaded', 'All 120 rows loaded']);
      announce.mockClear();

      emit(rows({ isPaused: true }));
      emit(rows({ isStopped: true }));
      emit({ status: 'stopped' });

      expect(said()).toEqual([
        'Paused at 60 rows. More rows can slow the app down', 'Stopped. 60 rows loaded', STOPPED_BEFORE_ROWS
      ]);
    }));

    it('says nothing from a hidden tab', fakeAsync(() => {
      const announce = vi.spyOn(TestBed.inject(LiveAnnouncer), 'announce').mockResolvedValue(undefined);
      TestBed.inject(TabActivity).setActive(false);

      emit({ status: 'stopped' });

      expect(announce).not.toHaveBeenCalled();
    }));
  });

  describe('cells', () => {
    const guid = '0f8fad5b-d9cb-469f-a165-70867728950e';
    const attr = (name: string, raw: any, formatted?: string, link?: string) => [name, { attributeLogicalName: name, attributeRawValue: raw, attributeFormattedValue: formatted, link }] as const;
    const typed = {
      header: {
        name: { logicalName: 'name', displayName: 'Account Name', type: 'String' },
        revenue: { logicalName: 'revenue', displayName: 'Annual Revenue', type: 'Money' },
        _parentid_value: { logicalName: '_parentid_value', displayName: 'Parent', type: 'Lookup' },
        accountid: { logicalName: 'accountid', displayName: 'Account', type: 'Uniqueidentifier' }
      },
      rows: [{
        rowIndex: 0,
        attributes: new Map([attr('name', 'ACC-10230'), attr('revenue', 1500, '$1,500.00'), attr('_parentid_value', guid, 'Contoso', 'https://org.example.com/x'), attr('accountid', guid)]),
        rowJson: {},
        dataverseRowLink: link
      }]
    } as MatTableRawData;

    const cell = (column: string) => {
      const host = fixture.nativeElement as HTMLElement;
      const index = fixture.componentInstance.displayedColumns().indexOf(column);
      return host.querySelectorAll('tr.result-row td')[index] as HTMLElement;
    };

    it('sets in monospace only the text that is a GUID, whichever way the lookup is shown', fakeAsync(() => {
      emit({ status: 'rows', result: typed });
      expect(cell('_parentid_value').classList).not.toContain('is-guid');
      expect(cell('_parentid_value').textContent.trim()).toBe('Contoso');
      expect(cell('accountid').classList).toContain('is-guid');
      expect(cell('name').classList).not.toContain('is-guid');

      fixture.componentInstance.setShowFormattedValues(false);
      fixture.detectChanges();

      expect(cell('_parentid_value').classList).toContain('is-guid');
      expect(cell('accountid').classList).toContain('is-guid');
    }));

    it('aligns numbers to the right with tabular figures, and nothing else', fakeAsync(() => {
      emit({ status: 'rows', result: typed });

      expect(cell('revenue').classList).toContain('is-numeric');
      expect(cell('revenue').classList).toContain('is-tabular');
      expect(cell('name').classList).not.toContain('is-numeric');
      expect(cell('name').classList).not.toContain('is-tabular');
    }));

    it('shows the row number column as "#", and the type of a column in the header', fakeAsync(() => {
      emit({ status: 'rows', result: typed });
      const headers = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('th')).map(th => th.textContent.trim());

      expect(headers[0]).toBe('#');
      expect(headers[2]).toContain('Annual Revenue');
      expect(headers[2]).toContain('Currency');
    }));
  });

  describe('filter and columns', () => {
    const column = (name: string) => ({ logicalName: name, displayName: name, type: 'String', id: `id of ${name}` });
    const table = (names: string[], columnSet: string, count = 30): MatTableRawData => ({
      columnSet,
      header: Object.fromEntries(names.map(name => [name, column(name)])),
      rows: Array.from({ length: count }, (_, rowIndex) => ({
        rowIndex,
        attributes: new Map(names.map(name => [name, { attributeLogicalName: name, attributeRawValue: `${name} ${rowIndex + 1}` }])),
        rowJson: {},
        dataverseRowLink: ''
      }))
    });
    const element = <T extends HTMLElement>(selector: string) => (fixture.nativeElement as HTMLElement).querySelector<T>(selector)!;
    const headers = () => Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('th.result-header-cell'))
      .map(th => th.querySelector('.header-name')!.textContent!.trim());
    const settle = () => {
      fixture.detectChanges();
      flush();
      fixture.detectChanges();
    };
    const type = (value: string) => {
      const field = element<HTMLInputElement>('.result-filter-input');
      field.value = value;
      field.dispatchEvent(new Event('input'));
      // flush() leaves the interval behind an RxJS timer alone
      tick(FILTER_DELAY_MS);
      tick(FILTER_ANNOUNCE_DELAY_MS);
      settle();
    };
    const component = () => fixture.componentInstance;

    it('filters the loaded rows, keeps their numbers and counts the pages of the matches', fakeAsync(() => {
      emit({ status: 'rows', result: table(['name'], 'a', 300), executionId: 1 });

      type('  NAME 2 ');

      // 2, 20 to 29 and 200 to 299, in pages of 25
      expect(component().filteredRows().map(row => row.number).slice(0, 3)).toEqual([2, 20, 21]);
      expect(element('.filter-count').textContent).toBe('111 of 300');
      expect(element('.footer-count').textContent).toContain('300 rows');
      expect(element('.footer-page-label').textContent).toContain('of 5');
    }));

    it('keeps the field and the header when no row matches, and says that only the loaded rows are searched', fakeAsync(() => {
      const continuation = { environmentUrl: undefined } as unknown as QueryContinuation;
      emit({ status: 'rows', result: table(['name'], 'a'), executionId: 1, continuation });
      expect(element('.result-filter-input').getAttribute('aria-label')).toBe('Filter loaded rows');

      type('zurich');

      expect(element('.no-matches').textContent).toContain('No loaded row matches "zurich"');
      expect(element('.no-matches').textContent).toContain('Only the 30 loaded rows are searched');
      expect(element('.filter-count').textContent).toBe('0 of 30 loaded');
      expect(headers()).toEqual(['#', 'name']);
      expect(element('.table-footer')).not.toBeNull();

      element('.no-matches button').click();
      settle();
      expect(element('.no-matches')).toBeNull();
      expect(element<HTMLInputElement>('.result-filter-input').value).toBe('');
    }));

    it('keeps the filter and the layout over a rerun with the same columns, also after no rows, and drops them for others', fakeAsync(() => {
      emit({ status: 'rows', result: table(['name', 'city', 'phone'], 'a'), executionId: 1 });
      component().moveColumnToEdge('id of phone', 'start');
      component().hideColumn('id of city');
      type('name 1');

      emit({ status: 'loading' });
      expect(element('.result-filter-input')).not.toBeNull();
      emit({ status: 'empty' });
      expect(element('.result-filter-input')).toBeNull();
      // the same columns, listed in another order by the query
      emit({ status: 'rows', result: table(['city', 'name', 'phone'], 'a'), executionId: 2 });
      settle();

      expect(headers()).toEqual(['#', 'phone', 'name']);
      expect(element<HTMLInputElement>('.result-filter-input').value).toBe('name 1');
      expect(component().filteredRows().length).toBe(11);

      emit({ status: 'rows', result: table(['name', 'city'], 'b'), executionId: 3 });
      settle();

      expect(headers()).toEqual(['#', 'name', 'city']);
      expect(element<HTMLInputElement>('.result-filter-input').value).toBe('');
      expect(component().filteredRows().length).toBe(30);
    }));

    it('applies the filter a moment after the last key, Enter at once, and tells the count after a rest', fakeAsync(() => {
      const announce = vi.spyOn(TestBed.inject(LiveAnnouncer), 'announce').mockResolvedValue(undefined);
      emit({ status: 'rows', result: table(['name'], 'a'), executionId: 1 });
      const field = element<HTMLInputElement>('.result-filter-input');
      const enter = (value: string) => {
        field.value = value;
        field.dispatchEvent(new Event('input'));
      };

      enter('name 1');
      tick(FILTER_DELAY_MS - 1);
      expect(component().filter()).toBe('');
      tick(1);
      expect(component().filter()).toBe('name 1');

      enter('name 2');
      field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      expect(component().filter()).toBe('name 2');
      tick(FILTER_ANNOUNCE_DELAY_MS);

      // a clear is not undone by the delayed text before it
      enter('name 3');
      component().clearFilter();
      tick(FILTER_DELAY_MS);
      expect(component().filter()).toBe('');
      tick(FILTER_ANNOUNCE_DELAY_MS);
      settle();

      expect(announce.mock.calls.map(call => call[0])).toEqual(['11 of 30 rows match', 'Filter cleared']);
    }));

    it('searches the columns on screen only', fakeAsync(() => {
      emit({ status: 'rows', result: table(['name', 'city'], 'a'), executionId: 1 });
      type('city 7');
      expect(component().filteredRows().length).toBe(1);

      component().hideColumn('id of city');
      settle();

      expect(component().filteredRows().length).toBe(0);
    }));

    it('marks the cell that was clicked, by the columns as they are shown', fakeAsync(() => {
      emit({ status: 'rows', result: table(['name', 'city', 'phone'], 'a'), executionId: 1 });
      component().moveColumnToEdge('id of phone', 'start');
      settle();

      element('tr.result-row td:nth-child(2)').click();

      expect(component().selectedColumn()).toBe('phone');
    }));

    it('moves, hides and sizes a column from the keys of its header', fakeAsync(() => {
      const host = fixture.nativeElement as HTMLElement;
      document.body.appendChild(host);
      host.style.width = '900px';
      host.style.height = '500px';
      emit({ status: 'rows', result: table(['name', 'city', 'phone'], 'a'), executionId: 1 });
      const header = (index: number) => host.querySelectorAll<HTMLElement>('th.result-header-cell')[index];
      const press = (index: number, key: string, modifiers: KeyboardEventInit = {}) => {
        const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...modifiers });
        header(index).dispatchEvent(event);
        settle();
        return event.defaultPrevented;
      };
      expect([1, 2, 3].map(index => header(index).tabIndex)).toEqual([0, -1, -1]);
      expect(header(0).hasAttribute('tabindex')).toBe(false);

      header(1).focus();
      press(1, 'ArrowRight');
      expect(document.activeElement).toBe(header(2));

      // "Back" of a browser must not run, also at the edge
      expect(press(1, 'ArrowLeft', { altKey: true })).toBe(true);
      press(2, 'ArrowLeft', { altKey: true });
      expect(headers()).toEqual(['#', 'city', 'name', 'phone']);
      expect(document.activeElement).toBe(header(1));

      const widths = () => [1, 2, 3].map(index => Math.round(header(index).getBoundingClientRect().width));
      const before = widths();
      press(1, 'ArrowRight', { shiftKey: true });
      expect(widths()).toEqual([before[0] + 16, before[1], before[2]]);

      press(1, 'Delete');
      expect(headers()).toEqual(['#', 'name', 'phone']);
      expect(document.activeElement).toBe(header(1));

      component().resetLayout();
      settle();
      expect(headers()).toEqual(['#', 'name', 'city', 'phone']);
      expect(component().pinned()).toBe(false);
      host.remove();
    }));

    it('holds the widths while the filter is on, without counting that as a layout of its own', fakeAsync(() => {
      const host = fixture.nativeElement as HTMLElement;
      document.body.appendChild(host);
      host.style.width = '900px';
      host.style.height = '500px';
      emit({ status: 'rows', result: table(['name', 'city'], 'a'), executionId: 1 });
      const widths = () => Array.from(host.querySelectorAll('th.result-header-cell')).map(th => Math.round(th.getBoundingClientRect().width));
      const before = widths();

      type('zurich');

      expect(widths()).toEqual(before);
      expect(component().canResetLayout()).toBe(false);

      type('');
      expect(component().pinned()).toBe(false);
      host.remove();
    }));

    // not fakeAsync: a ResizeObserver reports on a real frame
    it('gives a width to a column that arrived while the panel was hidden, once it is shown', async () => {
      const host = fixture.nativeElement as HTMLElement;
      document.body.appendChild(host);
      host.style.display = 'block';
      host.style.width = '900px';
      host.style.height = '500px';
      const show = (names: string[]) => {
        state$.next({ status: 'rows', result: table(names, 'a'), executionId: 1 });
        fixture.detectChanges();
      };
      const cityWidth = () => component().headers()[2]?.width;
      show(['name']);
      component().resizeColumnBy('id of name', 16);

      host.style.display = 'none';
      show(['name', 'city']);
      await fixture.whenStable();
      expect(cityWidth()).toBeUndefined();

      host.style.display = 'block';
      // "city 1" and its padding, far less than the widest a new column may be
      await expect.poll(cityWidth).toBeGreaterThan(0);
      expect(cityWidth()).toBeLessThan(MAX_NEW_COLUMN_WIDTH);
      host.remove();
    });
  });

  describe('selection, copy and export', () => {
    const answer = { value: ['the whole answer'] };
    let raw$: BehaviorSubject<any>;
    let writeText: Mock;
    let save: Mock;
    let announce: Mock;

    const host = () => fixture.nativeElement as HTMLElement;
    const component = () => fixture.componentInstance;
    const data = (count = 6, extra: Partial<MatTableRawData> = {}): MatTableRawData => ({
      entityName: 'account',
      header: {
        name: { logicalName: 'name', displayName: 'Account Name', type: 'String' },
        revenue: { logicalName: 'revenue', displayName: 'Revenue', type: 'Money' }
      },
      rows: Array.from({ length: count }, (_, rowIndex) => ({
        rowIndex,
        attributes: new Map([
          ['name', { attributeLogicalName: 'name', attributeRawValue: `Name ${rowIndex + 1}` }],
          ['revenue', { attributeLogicalName: 'revenue', attributeRawValue: -5 as any, attributeFormattedValue: '-$5.00' }]
        ]),
        rowJson: { number: rowIndex + 1 },
        dataverseRowLink: `https://org.example.com/record/${rowIndex + 1}`
      })),
      ...extra
    });

    const settle = () => {
      fixture.detectChanges();
      flush();
      fixture.detectChanges();
    };
    const show = (result: MatTableRawData, extra: Partial<RowsState> = {}) => {
      emit({ status: 'rows', result, executionId: 1, ...extra });
      component().onPageChange({ pageIndex: 0, pageSize: 25, length: result.rows.length });
      settle();
    };
    const cell = (row: number, column: number) =>
      host().querySelectorAll('tr.result-row')[row].querySelectorAll<HTMLTableCellElement>('td.result-cell')[column];
    const click = (row: number, column: number, modifiers: MouseEventInit = {}) => {
      cell(row, column).dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ...modifiers }));
      settle();
    };
    const press = (key: string, modifiers: KeyboardEventInit = {}) => {
      const event = new KeyboardEvent('keydown', {
        key, code: key.length === 1 ? `Key${key.toUpperCase()}` : key, bubbles: true, cancelable: true, ...modifiers
      });
      document.activeElement!.dispatchEvent(event);
      settle();
      return event.defaultPrevented;
    };
    const selected = () => Array.from(host().querySelectorAll('tr.result-row'))
      .flatMap((row, index) => row.getAttribute('aria-selected') === 'true' ? [index + 1] : []);
    const rawPanel = () => component().dataSourceSubject.value!.json as any;
    /** Ctrl+C: what reaches the clipboard, null when the browser is left to copy by itself */
    const dispatchCopy = () => {
      const clipboardData = new DataTransfer();
      const event = new ClipboardEvent('copy', { clipboardData, bubbles: true, cancelable: true });
      document.activeElement!.dispatchEvent(event);
      return event.defaultPrevented ? clipboardData.getData('text/plain') : null;
    };
    const copy = () => {
      const text = dispatchCopy();
      settle();
      return text;
    };
    const footer = () => host().querySelector<HTMLElement>('.footer-rows')!;
    const menu = (testId: string) => document.querySelector<HTMLElement>(`.cdk-overlay-container [data-testid="${testId}"]`)!;
    const items = (testId: string) => Array.from(menu(testId).querySelectorAll<HTMLButtonElement>('button'));
    const itemTexts = (testId: string) => items(testId).map(item => item.textContent!.trim().replace(/\s+/g, ' '));
    const pick = (testId: string, text: string) => {
      items(testId).find(item => item.textContent!.includes(text))!.click();
      settle();
    };
    const openCellMenu = (row: number, column: number) => {
      cell(row, column).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 }));
      settle();
    };
    const openExportMenu = () => {
      host().querySelector<HTMLButtonElement>('button.export-button')!.click();
      settle();
    };
    const closeMenu = () => {
      document.querySelector('.cdk-overlay-container [role="menu"]')
        ?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', keyCode: 27, bubbles: true }));
      settle();
    };

    beforeEach(() => {
      raw$ = new BehaviorSubject<any>(answer);
      writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined) as unknown as Mock;
      save = vi.spyOn(TestBed.inject(FileService), 'save').mockReturnValue(undefined) as unknown as Mock;
      announce = vi.spyOn(TestBed.inject(LiveAnnouncer), 'announce').mockResolvedValue(undefined) as unknown as Mock;
      // the component of the outer setup has taken its raw answer already
      fixture.destroy();
      vi.spyOn(TestBed.inject(XmlExecutorService), 'getRawDataverseRawResult').mockReturnValue(raw$);
      fixture = TestBed.createComponent(ResultTableComponent);
      document.body.appendChild(host());
      host().style.display = 'block';
      host().style.width = '900px';
      host().style.height = '600px';
      fixture.detectChanges();
    });

    afterEach(() => {
      localStorage.removeItem(CSV_SEPARATOR_STORAGE_KEY);
      fixture.destroy();
      host().remove();
    });

    it('selects the clicked row and outlines the cell, and a second click on that cell clears both', fakeAsync(() => {
      show(data());

      click(1, 1);
      expect(selected()).toEqual([2]);
      expect(cell(1, 1).classList).toContain('selected');
      expect(document.activeElement).toBe(cell(1, 1));
      expect(rawPanel()).toEqual({ number: 2 });

      click(1, 2);
      expect(selected()).toEqual([2]);
      expect(cell(1, 2).classList).toContain('selected');
      expect(cell(1, 1).classList).not.toContain('selected');

      click(1, 2);
      expect(selected()).toEqual([]);
      expect(rawPanel()).toBe(answer);
    }));

    it('adds rows with Ctrl and takes a range with Shift, also across pages, listed in the order of the table', fakeAsync(() => {
      show(data(60));

      click(3, 1);
      click(1, 1, { ctrlKey: true });
      expect(selected()).toEqual([2, 4]);
      expect(rawPanel()).toEqual([{ number: 2 }, { number: 4 }]);
      expect(host().querySelector('td.selected')).toBeNull();
      expect(footer().textContent).toContain('2 selected');

      component().goToPage(1);
      settle();
      click(0, 1, { shiftKey: true });
      expect(component().selectedCount()).toBe(25);
      expect(rawPanel()[0]).toEqual({ number: 2 });
      expect(rawPanel()[24]).toEqual({ number: 26 });
      expect(announce).toHaveBeenCalledWith('25 rows selected', 'polite');

      footer().querySelector<HTMLButtonElement>('.clear-selection')!.click();
      settle();
      expect(component().selectedCount()).toBe(0);
      expect(footer().textContent).not.toContain('selected');
      expect(rawPanel()).toBe(answer);
      expect(announce).toHaveBeenLastCalledWith('Selection cleared', 'polite');
    }));

    it('counts a single selected row in the footer only when it is on another page', fakeAsync(() => {
      show(data(60));
      click(0, 1);
      expect(footer().textContent).not.toContain('selected');

      component().goToPage(1);
      settle();
      expect(footer().textContent).toContain('1 selected');
    }));

    it('moves over the body by the keys, with one cell of it reached by Tab', fakeAsync(() => {
      show(data(60));
      const tabStops = () => host().querySelectorAll('td[tabindex="0"]');
      expect(tabStops().length).toBe(1);
      expect(tabStops()[0]).toBe(cell(0, 0));

      cell(0, 1).focus();
      expect(press('ArrowDown')).toBe(true);
      expect(document.activeElement).toBe(cell(1, 1));
      press('End');
      expect(document.activeElement).toBe(cell(1, 2));
      press('Home', { ctrlKey: true });
      expect(document.activeElement).toBe(cell(0, 0));
      expect(component().selectedCount()).toBe(0);

      press('ArrowRight');
      press('PageDown');
      expect(component().pageIndex()).toBe(1);
      expect(document.activeElement).toBe(cell(0, 1));
      press('PageUp');
      expect(component().pageIndex()).toBe(0);
      expect(tabStops()[0]).toBe(cell(0, 1));
    }));

    it('selects by Space, Shift with an arrow, Ctrl+A and Enter, and clears by Esc', fakeAsync(() => {
      show(data(60));
      cell(1, 1).focus();

      press(' ');
      expect(selected()).toEqual([2]);
      press(' ');
      expect(selected()).toEqual([]);

      announce.mockClear();
      press('ArrowDown', { shiftKey: true });
      press('ArrowDown', { shiftKey: true });
      expect(selected()).toEqual([2, 3, 4]);
      tick(SELECTION_ANNOUNCE_DELAY_MS);
      expect(announce.mock.calls.map(call => call[0])).toEqual(['3 rows selected']);

      expect(press('a', { ctrlKey: true })).toBe(true);
      expect(component().selectedCount()).toBe(60);

      expect(press('Escape')).toBe(true);
      expect(component().selectedCount()).toBe(0);
      expect(press('Escape')).toBe(false);

      press('Enter');
      expect(component().selectedCount()).toBe(1);
      expect(host().querySelector('td.selected')).toBe(document.activeElement);

      press('Home');
      press('Enter');
      expect(externalLink.openExternalLink).toHaveBeenCalledExactlyOnceWith('https://org.example.com/record/4');
    }));

    it('opens a link on a plain click only', fakeAsync(() => {
      show(data());
      const link = () => cell(0, 0).querySelector('a')!;

      link().dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true }));
      link().dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, shiftKey: true }));
      expect(externalLink.openExternalLink).not.toHaveBeenCalled();

      link().click();
      expect(externalLink.openExternalLink).toHaveBeenCalledOnce();
      settle();
    }));

    it('drops the selection when the filter changes, and keeps it over a toggle of the values without a filter', fakeAsync(() => {
      show(data());
      click(0, 1);
      click(1, 1, { ctrlKey: true });

      component().setShowFormattedValues(false);
      settle();
      expect(selected()).toEqual([1, 2]);

      component().onFilterInput('name');
      tick(FILTER_DELAY_MS);
      tick(FILTER_ANNOUNCE_DELAY_MS);
      settle();
      expect(component().selectedCount()).toBe(0);
      expect(rawPanel()).toBe(answer);

      click(0, 1);
      component().setShowFormattedValues(true);
      settle();
      expect(component().selectedCount()).toBe(0);

      click(0, 1);
      component().hideColumn('name');
      settle();
      expect(component().selectedCount()).toBe(0);
    }));

    it('shows the new answer in the raw panel after a new run, in either order of the two events', fakeAsync(() => {
      show(data());
      click(0, 1);
      const second = { value: ['second'] };
      raw$.next(second);
      show(data(3), { executionId: 2 });
      expect(rawPanel()).toBe(second);

      click(0, 1);
      emit({ status: 'loading' });
      const third = { value: ['third'] };
      raw$.next(third);
      expect(rawPanel()).toBe(third);
    }));

    it('tells the raw panel an answer with more rows from a new one and from selected rows', fakeAsync(() => {
      const kind = () => component().dataSourceSubject.value!.kind;
      const continuation = { environmentUrl: undefined, receivedRows: Array(3) } as unknown as QueryContinuation;
      show(data(), { continuation });
      expect(kind()).toBe('answer');

      click(0, 1);
      expect(kind()).toBe('selection');

      for (const loading of [{ isLoadingMore: true }, { isLoadingAll: true }]) {
        emit({ status: 'rows', result: data(), executionId: 1, continuation, ...loading });
        const more = { value: ['more'] };
        raw$.next(more);
        expect(kind()).toBe('moreRows');
        expect(rawPanel()).toBe(more);
      }

      emit({ status: 'loading' });
      raw$.next({ value: ['new'] });
      expect(kind()).toBe('answer');
    }));

    it('copies the outlined cell, else the selected rows with headers, else the focused cell', fakeAsync(() => {
      show(data());

      click(0, 2);
      expect(copy()).toBe('-$5.00');
      expect(footer().querySelector('.footer-copied')!.textContent!.trim()).toBe('Copied value');
      tick(COPIED_MESSAGE_MS);
      settle();
      expect(footer().querySelector('.footer-copied')).toBeNull();

      click(2, 1, { ctrlKey: true });
      expect(copy()).toBe('Account Name\tRevenue\r\nName 1\t-$5.00\r\nName 3\t-$5.00');
      expect(announce).toHaveBeenLastCalledWith('Copied 2 rows', 'polite');

      press('Escape');
      expect(copy()).toBe('Name 3');
    }));

    it('copies the row when the outlined cell is the row number, and nothing for an empty cell', fakeAsync(() => {
      const result = data(2);
      result.rows[1].attributes = new Map(result.rows[1].attributes as Map<string, CellData>).set('name', { attributeLogicalName: 'name', attributeRawValue: '' });
      show(result);

      click(0, 0);
      expect(copy()).toBe('Account Name\tRevenue\r\nName 1\t-$5.00');

      click(1, 1);
      expect(copy()).toBe('');
      expect(announce).toHaveBeenLastCalledWith('Cell is empty', 'polite');
    }));

    it('leaves a copy of selected text, of a field and outside the result to the browser', fakeAsync(() => {
      show(data());
      click(0, 1);

      window.getSelection()!.selectAllChildren(cell(0, 1));
      expect(copy()).toBeNull();
      window.getSelection()!.removeAllRanges();

      host().querySelector<HTMLInputElement>('.result-filter-input')!.focus();
      expect(copy()).toBeNull();

      (document.activeElement as HTMLElement).blur();
      expect(copy()).toBeNull();
    }));

    it('copies a value, the rows and the links from the menu of a cell', fakeAsync(() => {
      const result = data();
      result.rows[0].attributes = new Map(result.rows[0].attributes as Map<string, CellData>).set('name', {
        attributeLogicalName: 'name', attributeRawValue: 'guid', attributeFormattedValue: 'Maria', link: 'https://org.example.com/contact'
      });
      show(result);
      click(1, 1);
      click(2, 1, { ctrlKey: true });

      // on a row that is not selected the menu selects it first
      openCellMenu(0, 1);
      expect(selected()).toEqual([1]);
      expect(cell(0, 1).classList).toContain('selected');
      expect(itemTexts('cell-menu'))
        .toEqual(['Copy value Ctrl+C', 'Copy row', 'Copy link to record 1', 'Copy link to Maria']);
      pick('cell-menu', 'Copy link to Maria');
      expect(writeText).toHaveBeenLastCalledWith('https://org.example.com/contact');
      expect(announce).toHaveBeenLastCalledWith('Copied link to Maria', 'polite');
      expect(document.activeElement).toBe(cell(0, 1));

      click(2, 1, { ctrlKey: true });
      openCellMenu(2, 2);
      expect(selected()).toEqual([1, 3]);
      expect(itemTexts('cell-menu')).toEqual(['Copy value', 'Copy 2 rows Ctrl+C', 'Copy link to record 3']);
      pick('cell-menu', 'Copy value');
      expect(writeText).toHaveBeenLastCalledWith('-$5.00');
      // with several rows the outline goes with the menu, so Ctrl+C takes the rows again
      expect(host().querySelector('td.selected')).toBeNull();

      openCellMenu(2, 0);
      expect(itemTexts('cell-menu')).toEqual(['Copy 2 rows Ctrl+C', 'Copy link to record 3']);
      pick('cell-menu', 'Copy 2 rows');
      expect(writeText).toHaveBeenLastCalledWith('Account Name\tRevenue\r\nMaria\t-$5.00\r\nName 3\t-$5.00');
    }));

    it('takes Ctrl+C in an open menu, as the hint in it says', fakeAsync(() => {
      show(data());
      openCellMenu(0, 2);
      items('cell-menu')[0].focus();
      expect(copy()).toBe('-$5.00');
      closeMenu();

      click(1, 1, { ctrlKey: true });
      const bothRows = 'Account Name\tRevenue\r\nName 1\t-$5.00\r\nName 2\t-$5.00';
      openExportMenu();
      items('export-menu')[0].focus();
      expect(copy()).toBe(bothRows);
      closeMenu();

      openCellMenu(0, 2);
      items('cell-menu')[0].focus();
      expect(copy()).toBe(bothRows);
      closeMenu();
    }));

    it('keeps the record link item, off and with the reason, when the row has no record id', fakeAsync(() => {
      const result = data(1);
      result.rows[0].dataverseRowLink = '';
      show(result);

      openCellMenu(0, 1);
      const item = items('cell-menu').find(button => button.textContent!.includes('Copy link to record 1'))!;

      expect(item.disabled).toBe(true);
      expect(document.getElementById(item.getAttribute('aria-describedby')!)!.textContent).toBe('No record id in this result');
      closeMenu();
    }));

    it('keeps the selection and says so when the clipboard refuses', fakeAsync(() => {
      const error = vi.spyOn(TestBed.inject(NotificationService), 'showError').mockReturnValue(undefined);
      writeText.mockRejectedValue(new Error('denied'));
      show(data());
      click(0, 1);

      openCellMenu(0, 1);
      pick('cell-menu', 'Copy row');

      expect(error).toHaveBeenCalledExactlyOnceWith('Could not copy the rows.');
      expect(component().selectedCount()).toBe(1);
      expect(footer().querySelector('.footer-copied')).toBeNull();
    }));

    it('exports every filtered row of all pages, without hidden columns, with the chosen separator', fakeAsync(() => {
      show(data(60));
      component().hideColumn('revenue');
      settle();

      openExportMenu();
      expect(itemTexts('export-menu')).toEqual(['Copy all 60 rows', 'Copy selected rows Ctrl+C', 'Export 60 rows to CSV']);
      expect(menu('export-menu').textContent).toContain('1 hidden column is left out.');
      pick('export-menu', 'to CSV');

      const [name, text, type] = save.mock.lastCall!;
      expect(name).toMatch(/^account \d{4}-\d{2}-\d{2} \d{2}-\d{2}\.csv$/);
      expect(type).toBe('text/csv;charset=utf-8');
      expect(text.startsWith('\uFEFFAccount Name\r\nName 1\r\n')).toBe(true);
      expect(text.endsWith('Name 60\r\n')).toBe(true);
      expect(announce).toHaveBeenLastCalledWith('Exporting 60 rows to CSV', 'polite');

      TestBed.inject(CsvSeparatorService).setSeparator('semicolon');
      component().resetLayout();
      component().onFilterInput('name 2');
      tick(FILTER_DELAY_MS);
      tick(FILTER_ANNOUNCE_DELAY_MS);
      settle();
      openExportMenu();
      expect(itemTexts('export-menu')).toContain('Export 11 matching rows to CSV');
      pick('export-menu', 'to CSV');

      expect(save.mock.lastCall![1].startsWith('\uFEFFAccount Name;Revenue\r\nName 2;-$5.00\r\nName 20;-$5.00\r\n')).toBe(true);
    }));

    it('keeps the focus on Clear selection over Ctrl+C, so that it copies again', async () => {
      // the button has a transition, so it stays visible for a moment after its parent hides
      const transition = () => new Promise(done => setTimeout(done, 400));
      fakeAsync(() => {
        show(data());
        click(0, 1);
        click(1, 1, { ctrlKey: true });
      })();
      const clear = footer().querySelector<HTMLButtonElement>('.clear-selection')!;
      clear.focus();
      const bothRows = 'Account Name\tRevenue\r\nName 1\t-$5.00\r\nName 2\t-$5.00';

      expect(dispatchCopy()).toBe(bothRows);
      fixture.detectChanges();
      await transition();

      expect(footer().querySelector('.footer-copied')).not.toBeNull();
      expect(document.activeElement).toBe(clear);
      expect(dispatchCopy()).toBe(bothRows);
    });

    it('names a single row without "all"', fakeAsync(() => {
      show(data(1));
      openExportMenu();
      expect(itemTexts('export-menu')[0]).toBe('Copy 1 row');
      closeMenu();

      show(data(1), { continuation: { environmentUrl: undefined, receivedRows: [] } as unknown as QueryContinuation });
      openExportMenu();
      expect(itemTexts('export-menu')[0]).toBe('Copy 1 loaded row');
      closeMenu();
    }));

    it('says what the export leaves out while the result is incomplete', fakeAsync(() => {
      const continuation = { environmentUrl: undefined, receivedRows: [] } as unknown as QueryContinuation;
      const loadAll = vi.fn();
      Object.assign(TestBed.inject(XmlExecutorService), { loadAll });
      const note = () => menu('export-menu').querySelector('.result-menu-note')?.textContent!.trim();
      show(data(), { continuation });

      openExportMenu();
      expect(itemTexts('export-menu'))
        .toEqual(['Copy all 6 loaded rows', 'Copy selected rows Ctrl+C', 'Export 6 loaded rows to CSV', 'Load all rows']);
      expect(note()).toBe('Loaded rows only, the query has more.');
      pick('export-menu', 'Load all rows');
      expect(loadAll).toHaveBeenCalledOnce();

      show(data(), { continuation, isLoadingAll: true });
      openExportMenu();
      expect(note()).toBe('Still loading. Wait or press Stop.');
      expect(items('export-menu').filter(item => !item.disabled)).toEqual([]);
      closeMenu();

      show(data(), { isCutOff: true });
      openExportMenu();
      expect(note()).toBe(CUT_OFF_NOTICE);
      closeMenu();
    }));
  });

  describe('view options', () => {
    it('tells the strip about every change, and does not repeat itself', fakeAsync(() => {
      const seen: any[] = [];
      fixture.componentInstance.viewOptionsChange.subscribe(options => seen.push(options));

      fixture.componentInstance.setRawPanelOpen(true);
      fixture.componentInstance.setRawPanelOpen(true);
      fixture.componentInstance.setShowFormattedValues(false);
      fixture.componentInstance.togglePanel();

      expect(seen).toEqual([
        { showFormattedValues: true, rawPanelOpen: true },
        { showFormattedValues: false, rawPanelOpen: true },
        { showFormattedValues: false, rawPanelOpen: false }
      ]);
      flush();
    }));
  });
});
