import type { Mock, MockedObject } from 'vitest';
import { ComponentFixture, TestBed, fakeAsync, flush } from '@angular/core/testing';
import { Component } from '@angular/core';
import { AngularSplitModule } from 'angular-split';
import { BehaviorSubject, Subject } from 'rxjs';
import { ExternalLinkService } from 'src/app/services/external-link.service';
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
    expect(text()).toContain('60 rows loaded, more are available');

    const component = fixture.componentInstance;
    component.onPageChange({ pageIndex: 1, pageSize: component.pageSize(), length: 60 });
    emit({ status: 'rows', result: first, executionId: 1, continuation, isLoadingMore: true });
    expect(component.pageIndex()).toBe(1);

    emit({ status: 'rows', result: manyRows(120), executionId: 1 });

    expect(component.pageIndex()).toBe(1);
    expect(component.totalRows()).toBe(120);
    expect(text()).not.toContain('more are available');
  }));

  it('shows the total record count in the footer', fakeAsync(() => {
    const continuation = { environmentUrl: undefined } as unknown as QueryContinuation;
    emit({ status: 'rows', result: manyRows(60), executionId: 1, continuation, totalRecordCount: { count: 1234, limitExceeded: false } });
    expect(text()).toContain('60 of 1234 rows loaded');
    expect(button('load-more')).not.toBeNull();

    emit({ status: 'rows', result: manyRows(120), executionId: 1, totalRecordCount: { count: 120, limitExceeded: false } });
    expect(text()).toContain('120 of 120 rows');

    emit({ status: 'rows', result: manyRows(60), executionId: 2, continuation, totalRecordCount: { count: null, limitExceeded: true } });
    expect(text()).toContain('60 of 5000+ rows loaded');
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
    const selected = component.selectedRow();
    const before = rowElements();
    expect(nameCell()).toBe('One');

    component.toggleValueFormat();
    fixture.detectChanges();
    flush();

    expect(nameCell()).toBe('1');
    expect(component.pageIndex()).toBe(1);
    expect(component.selectedRow()).toBe(selected);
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
