import { ComponentFixture, TestBed, fakeAsync, flush } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { provideRouter } from '@angular/router';
import { BehaviorSubject, Subject } from 'rxjs';
import { ExternalLinkService } from 'src/app/services/external-link.service';
import { ACTIVE_ENVIRONMENT_MODEL } from 'src/app/models/tokens';
import { provideQueryBuilderTesting } from '../services/query-builder-test-providers';
import { ExecutionState, MatTableRawData, QueryContinuation, XmlExecutorService } from '../services/xml-executor.service';
import { ResultTableComponent } from './result-table.component';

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
        provideNoopAnimations(),
        // the page links of the pagination are router links
        provideRouter([]),
        { provide: ACTIVE_ENVIRONMENT_MODEL, useValue: new BehaviorSubject(null) },
        { provide: ExternalLinkService, useValue: externalLink },
        { provide: XmlExecutorService, useValue: { state$, getRawDataverseRawResult: () => new BehaviorSubject(null) } }
      ]
    });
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
