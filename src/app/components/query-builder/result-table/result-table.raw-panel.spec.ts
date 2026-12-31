import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpTestingController } from '@angular/common/http/testing';
import { By } from '@angular/platform-browser';
import { HlmDialogService } from '@spartan-ng/helm/dialog';
import { NEVER, of } from 'rxjs';
import { EnvironmentModel } from 'src/app/models/environment-model';
import { ExternalLinkService } from 'src/app/services/external-link.service';
import { SessionStore } from 'src/app/services/session-store';
import { TabActivity } from 'src/app/tabs/tab-activity';
import { RawJsonPages } from '../../raw-result-panel/raw-json-pages';
import { RawResultPanelComponent } from '../../raw-result-panel/raw-result-panel.component';
import { createNode } from '../core/model-node';
import { provideQueryBuilderTesting } from '../services/query-builder-test-providers';
import { ColumnPlan } from '../services/result-table/column-plan';
import { RowsState, XmlExecutorService } from '../services/xml-executor.service';
import { ResultTableComponent } from './result-table.component';

describe('ResultTableComponent: the raw panel while more rows load (PER-416)', () => {
  const metadata = {
    value: [{ LogicalName: 'name', DisplayName: { UserLocalizedLabel: { Label: 'Name' } }, AttributeType: 'String', IsValidForForm: true }]
  };
  const annotation = `<cookie pagenumber="2" pagingcookie="${encodeURIComponent(encodeURIComponent('<cookie />'))}" />`;
  const rows = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, index) => ({ name: `Name ${from + index}` }));
  const lastPage = (from: number, to: number) => ({ value: rows(from, to) });
  const page = (from: number, to: number) => ({
    value: rows(from, to),
    '@Microsoft.Dynamics.CRM.morerecords': true,
    '@Microsoft.Dynamics.CRM.fetchxmlpagingcookie': annotation
  });
  const rowLength = JSON.stringify([[{ name: 'Name 1' }]], null, 2).length - '[\n  [\n    '.length - '\n  ]\n]'.length;

  let fixture: ComponentFixture<ResultTableComponent>;
  let service: XmlExecutorService;
  let http: HttpTestingController;
  let panel: RawResultPanelComponent;

  const view = () => panel.editorView;
  const text = () => view().state.doc.toString();
  const cursor = () => view().state.selection.main.head;
  const label = () => (fixture.nativeElement as HTMLElement).querySelector('.raw-parts-label')?.textContent!.trim() ?? null;
  const frame = () => new Promise(resolve => requestAnimationFrame(resolve));

  const answer = async (response: object) => {
    const request = await vi.waitFor(() => http.expectOne(sent => sent.url.includes('?fetchXml=')));
    request.flush(response);
  };
  const shown = async (count: number) => {
    await vi.waitFor(() => {
      http.match(sent => sent.url.includes('/Attributes?')).forEach(request => request.flush(metadata));
      const state = service['executionState'].value as RowsState;
      expect(state.result.rows.length).toBe(count);
      expect(state.isLoadingAll || state.isLoadingMore).toBeFalsy();
    });
    fixture.detectChanges();
  };

  /** Executes a query and opens the raw panel: more than four rows are split into parts of three */
  const openWith = async (response: { value: unknown[] }) => {
    service.execute('<fetch><entity name="account" /></fetch>', createNode('1', 'fetch'));
    await answer(response);
    await shown(response.value.length);
    fixture.componentInstance.togglePanel();
    fixture.detectChanges();
    panel = fixture.debugElement.query(By.directive(RawResultPanelComponent)).componentInstance;
    panel['pages'] = new RawJsonPages(rowLength * 4, rowLength * 3);
  };

  /** The cursor on the last row, and the editor scrolled down to it */
  const moveDown = async (name: string) => {
    view().dom.style.height = '60px';
    view().dispatch({ selection: { anchor: text().indexOf(name) } });
    view().scrollDOM.scrollTop = view().scrollDOM.scrollHeight;
    await frame();
    expect(view().scrollDOM.scrollTop).toBeGreaterThan(0);
  };

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    // angular-split warns about the sizes of a table that is not on the screen
    vi.spyOn(console, 'warn').mockReturnValue(undefined);
    TestBed.configureTestingModule({
      imports: [ResultTableComponent],
      providers: [
        ...provideQueryBuilderTesting(),
        TabActivity,
        { provide: ExternalLinkService, useValue: {} },
        { provide: HlmDialogService, useValue: { open: () => ({ closed$: NEVER }) } }
      ]
    });
    const columnPlan: ColumnPlan = { aggregate: false, entities: [{ entityName: 'account', alias: null, attributes: [], allAttributes: true }] };
    vi.spyOn(XmlExecutorService.prototype as any, 'treeSource')
      .mockImplementation(() => ({ entitySetName: () => of('accounts'), columnPlan: () => columnPlan }));

    TestBed.inject(SessionStore).setEnvironment({ url: 'https://org.example.com' } as EnvironmentModel);
    service = TestBed.inject(XmlExecutorService);
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(ResultTableComponent);
    document.body.appendChild(fixture.nativeElement);
    fixture.detectChanges();
  });

  afterEach(() => (fixture.nativeElement as HTMLElement).remove());

  it('keeps the place when Load all leaves the rows on screen', async () => {
    await openWith(page(1, 2));
    const place = text().indexOf('Name 2');
    view().dispatch({ selection: { anchor: place } });

    fixture.componentInstance.loadAll();
    await answer(lastPage(3, 3));
    await shown(3);

    expect(text()).toContain('Name 3');
    expect(cursor()).toBe(place);
  });

  it('keeps the place when Stop ends Load all', async () => {
    await openWith(page(1, 2));
    const place = text().indexOf('Name 2');
    view().dispatch({ selection: { anchor: place } });

    fixture.componentInstance.loadAll();
    await answer(page(3, 3));
    service.stop();
    await shown(3);

    expect(text()).toContain('Name 3');
    expect(cursor()).toBe(place);
  });

  it.each(['loadAll', 'loadMore'] as const)('opens line 1 when %s splits the result and the rows on screen go', async load => {
    await openWith(page(1, 4));
    await moveDown('Name 4');

    fixture.componentInstance[load]();
    await answer(lastPage(5, 8));
    await shown(8);
    await frame();

    expect(label()).toBe('Rows 1 - 3 of 8');
    expect(cursor()).toBe(0);
    expect(view().scrollDOM.scrollTop).toBe(0);
  });
});
