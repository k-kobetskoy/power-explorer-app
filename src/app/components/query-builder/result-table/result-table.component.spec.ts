import { ComponentFixture, TestBed, fakeAsync, flush } from '@angular/core/testing';
import { Component } from '@angular/core';
import { provideRouter } from '@angular/router';
import { AngularSplitModule } from 'angular-split';
import { BehaviorSubject, Subject } from 'rxjs';
import { ExternalLinkService } from 'src/app/services/external-link.service';
import { ACTIVE_ENVIRONMENT_MODEL } from 'src/app/models/tokens';
import { provideQueryBuilderTesting } from '../services/query-builder-test-providers';
import { ExecutionState, MatTableRawData, QueryContinuation, XmlExecutorService } from '../services/xml-executor.service';
import { ResultTableComponent } from './result-table.component';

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
  let externalLink: jasmine.SpyObj<ExternalLinkService>;
  let fixture: ComponentFixture<ResultTableComponent>;
  let warn: jasmine.Spy;

  const text = () => (fixture.nativeElement as HTMLElement).textContent;
  const emit = (state: ExecutionState) => {
    state$.next(state);
    fixture.detectChanges();
    flush();
  };

  beforeEach(() => {
    // installed before the first render: angular-split checks its areas as soon as they are created
    warn = spyOn(console, 'warn');
    state$ = new BehaviorSubject<ExecutionState>({ status: 'idle' });
    externalLink = jasmine.createSpyObj<ExternalLinkService>('ExternalLinkService', ['openExternalLink']);
    TestBed.configureTestingModule({
      imports: [ResultTableComponent],
      providers: [
        ...provideQueryBuilderTesting(),
        // the page links of the pagination are router links
        provideRouter([]),
        { provide: ACTIVE_ENVIRONMENT_MODEL, useValue: new BehaviorSubject(null) },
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

    const splitWarnings = warn.calls.allArgs().filter(args => String(args[0]).startsWith('as-split:'));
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
    host.querySelector<HTMLElement>('.closed-panel-icon').click();
    fixture.detectChanges();
    flush();

    // angular-split 20 lays the areas out as a grid; a display of our own on the split makes them as wide as their content
    expect(getComputedStyle(host.querySelector('as-split')).display).toBe('grid');

    const areas = () => Array.from(host.querySelectorAll<HTMLElement>('as-split-area'));
    const width = (element: Element) => Math.round(element.getBoundingClientRect().width);
    const gutter = host.querySelector<HTMLElement>('.as-split-gutter');
    const box = gutter.getBoundingClientRect();
    const rawBefore = width(areas()[1]);
    const mouse = (type: string, target: EventTarget, x: number) =>
      target.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: box.top + 20, button: 0 }));

    // One column only: the controls and the footer still take the whole width of the area
    const area = width(areas()[0]);
    expect(width(host.querySelector('.table-controls'))).toBe(area);
    expect(width(host.querySelector('.table-footer'))).toBe(area);
    expect(width(host.querySelector('.table-container'))).toBe(area);

    const startX = box.left + box.width / 2;
    mouse('mousedown', gutter, startX);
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

    (fixture.nativeElement as HTMLElement).querySelector<HTMLAnchorElement>('a.row-number-link').click();
    flush();

    expect(externalLink.openExternalLink).toHaveBeenCalledOnceWith(link);
  }));

  it('shows the columns in the order of the header', fakeAsync(() => {
    const column = (name: string) => ({ logicalName: name, displayName: name, type: 'String' });
    const header = { name: column('name'), createdon: column('createdon'), accountid: column('accountid') };

    emit({ status: 'rows', result: { ...result, header } });

    expect(fixture.componentInstance.displayedColumns).toEqual(['No.', 'name', 'createdon', 'accountid']);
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

    const component = fixture.componentInstance;
    const scroll = host.querySelector<HTMLElement>('.table-scroll-container');
    const rowHeight = host.querySelector('tr.result-row').getBoundingClientRect().height;

    expect(component.pageSize).toBeGreaterThan(10);
    expect(component.pageSizeOptions).toContain(component.pageSize);
    expect(host.querySelectorAll('tr.result-row').length).toBe(component.pageSize);
    expect(scroll.scrollHeight).toBeLessThanOrEqual(scroll.clientHeight);
    // no room is left for another row
    expect(scroll.clientHeight - scroll.scrollHeight).toBeLessThan(rowHeight);
    host.remove();
  }));

  it('keeps the size picked in the paginator for the next results', fakeAsync(() => {
    emit({ status: 'rows', result: manyRows(200), executionId: 1 });
    fixture.componentInstance.onPageChange({ pageIndex: 0, pageSize: 100, length: 200 });

    emit({ status: 'rows', result: manyRows(200), executionId: 2 });

    expect(fixture.componentInstance.pageSize).toBe(100);
  }));

  it('moves to the page picked in the pagination, whose pages count from 1', fakeAsync(() => {
    emit({ status: 'rows', result: manyRows(60), executionId: 1 });
    const component = fixture.componentInstance;
    const links = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>('[hlmPaginationLink]'));

    links.find(element => element.textContent.trim() === '2').click();
    fixture.detectChanges();
    flush();

    expect(component.pageIndex).toBe(1);
    expect(component.paginatedData[0]['No.']).toBe(component.pageSize + 1);
  }));

  it('keeps the first row of the page in view when the page size changes', fakeAsync(() => {
    emit({ status: 'rows', result: manyRows(200), executionId: 1 });
    const component = fixture.componentInstance;
    component.onPageChange({ pageIndex: 3, pageSize: 25, length: 200 });

    component.onPageSizeChange(50);

    // the first row of the old page, number 76, is on page 2 of 50 rows (index 1)
    expect(component.pageSize).toBe(50);
    expect(component.pageIndex).toBe(1);
  }));

  it('keeps the current page when rows are appended', fakeAsync(() => {
    const continuation = { environmentUrl: undefined } as QueryContinuation;
    const first = manyRows(60);
    emit({ status: 'rows', result: first, executionId: 1, continuation });
    expect(text()).toContain('60 rows loaded, more are available');

    const component = fixture.componentInstance;
    component.onPageChange({ pageIndex: 1, pageSize: component.pageSize, length: 60 });
    emit({ status: 'rows', result: first, executionId: 1, continuation, isLoadingMore: true });
    expect(component.pageIndex).toBe(1);

    emit({ status: 'rows', result: manyRows(120), executionId: 1 });

    expect(component.pageIndex).toBe(1);
    expect(component.totalRows).toBe(120);
    expect(text()).not.toContain('more are available');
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
    const selected = component.selectedRow;
    const before = rowElements();
    expect(nameCell()).toBe('One');

    component.toggleValueFormat();
    fixture.detectChanges();
    flush();

    expect(nameCell()).toBe('1');
    expect(component.pageIndex).toBe(1);
    expect(component.selectedRow).toBe(selected);
    expect(component.selectedOverflowCell).toBeNull();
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
});
