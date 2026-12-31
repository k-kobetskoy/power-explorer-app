import { ComponentFixture, TestBed } from '@angular/core/testing';
import { LiveAnnouncer } from '@angular/cdk/a11y';
import { openSearchPanel } from '@codemirror/search';
import { BehaviorSubject, of } from 'rxjs';
import { ThemeService } from 'src/app/services/theme.service';
import { TabActivity } from '../../tabs/tab-activity';
import { RawJsonPages } from './raw-json-pages';
import { RawContent, RawResultPanelComponent } from './raw-result-panel.component';

describe('RawResultPanelComponent', () => {
  let fixture: ComponentFixture<RawResultPanelComponent>;
  let data: BehaviorSubject<RawContent | null>;
  let announce: ReturnType<typeof vi.spyOn>;

  const rows = (count: number) => Array.from({ length: count }, (_, index) => ({ name: `Name ${index + 1}` }));
  const answer = (count: number, extra: object = {}) => ({ value: rows(count), ...extra });
  const rowLength = JSON.stringify([[{ name: 'Name 1' }]], null, 2).length - '[\n  [\n    '.length - '\n  ]\n]'.length;

  const host = () => fixture.nativeElement as HTMLElement;
  const view = () => fixture.componentInstance.editorView;
  const text = () => view().state.doc.toString();
  const strip = () => host().querySelector<HTMLElement>('.raw-parts');
  const label = () => strip()?.querySelector('.raw-parts-label')!.textContent!.trim() ?? null;
  const previous = () => host().querySelector<HTMLButtonElement>('button.previous-rows')!;
  const next = () => host().querySelector<HTMLButtonElement>('button.next-rows')!;
  const note = () => host().querySelector('.raw-search-note');

  const show = (content: RawContent | null) => {
    data.next(content);
    fixture.detectChanges();
  };
  const click = (button: HTMLButtonElement) => {
    button.focus();
    button.click();
    fixture.detectChanges();
  };
  const create = (content: RawContent | null) => {
    data = new BehaviorSubject(content);
    fixture = TestBed.createComponent(RawResultPanelComponent);
    // three rows to a part; a result of more than four is split
    fixture.componentInstance['pages'] = new RawJsonPages(rowLength * 4, rowLength * 3);
    fixture.componentInstance.dataSource = data;
    document.body.appendChild(host());
    fixture.detectChanges();
  };

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [RawResultPanelComponent],
      providers: [TabActivity, { provide: ThemeService, useValue: { resolvedTheme$: of('dark') } }],
    });
    announce = vi.spyOn(TestBed.inject(LiveAnnouncer), 'announce').mockResolvedValue(undefined);
  });

  afterEach(() => host().remove());

  it('destroys the CodeMirror view when the component is destroyed', () => {
    create({ json: { a: 1 }, kind: 'answer' });
    const editor = view();
    vi.spyOn(editor, 'destroy');
    fixture.destroy();
    expect(editor.destroy).toHaveBeenCalled();
  });

  it('shows a result that fits whole, without the row of parts', () => {
    create({ json: answer(4), kind: 'answer' });

    expect(text()).toBe(JSON.stringify(answer(4), null, 2));
    expect(strip()).toBeNull();
  });

  it('shows a long result it was opened with in parts', () => {
    create({ json: answer(8), kind: 'answer' });

    expect(text()).toBe(JSON.stringify(answer(3), null, 2));
    expect(label()).toBe('Rows 1 - 3 of 8');
    expect(strip()!.getAttribute('role')).toBe('group');
    expect(strip()!.getAttribute('aria-label')).toBe('Raw JSON rows');
    expect(previous().getAttribute('aria-disabled')).toBe('true');
    expect(next().getAttribute('aria-disabled')).toBeNull();
  });

  it('turns the parts, keeps the focus on the button and tells the screen reader', () => {
    create({ json: answer(8), kind: 'answer' });
    view().dispatch({ selection: { anchor: 10 } });

    click(next());
    expect(label()).toBe('Rows 4 - 6 of 8');
    expect(text()).toContain('Name 4');
    expect(view().state.selection.main.head).toBe(0);
    expect(announce).toHaveBeenLastCalledWith('Rows 4 to 6 of 8', 'polite');

    click(next());
    expect(label()).toBe('Rows 7 - 8 of 8');
    expect(next().getAttribute('aria-disabled')).toBe('true');
    expect(document.activeElement).toBe(next());

    announce.mockClear();
    click(next());
    expect(label()).toBe('Rows 7 - 8 of 8');
    expect(announce).not.toHaveBeenCalled();

    click(previous());
    expect(label()).toBe('Rows 4 - 6 of 8');
    expect(document.activeElement).toBe(previous());
  });

  it('keeps the part on screen when rows are added to the answer', () => {
    const loaded = rows(8);
    create({ json: { value: loaded, '@cookie': 'first' }, kind: 'answer' });
    click(next());
    click(next());
    view().dispatch({ selection: { anchor: text().indexOf('Name 8') } });
    const cursor = view().state.selection.main.head;
    announce.mockClear();

    const grown = [...loaded, ...rows(4)];
    show({ json: { value: grown, '@cookie': 'next' }, kind: 'moreRows' });

    expect(label()).toBe('Rows 7 - 9 of 12');
    expect(text()).toBe(JSON.stringify({ value: grown.slice(6, 9), '@cookie': 'next' }, null, 2));
    expect(view().state.selection.main.head).toBe(cursor);
    expect(announce).not.toHaveBeenCalled();
  });

  it('labels the selected rows and returns to the first part of the answer after them', () => {
    const json = answer(8);
    create({ json, kind: 'answer' });
    click(next());

    show({ json: rows(6), kind: 'selection' });
    expect(label()).toBe('1 - 3 of 6 selected');
    click(next());
    expect(announce).toHaveBeenLastCalledWith('Selected rows 4 to 6 of 6', 'polite');

    show({ json, kind: 'answer' });
    expect(label()).toBe('Rows 1 - 3 of 8');
  });

  it('opens the first part of the whole answer when rows are added while rows are selected', () => {
    create({ json: rows(6), kind: 'selection' });
    click(next());

    show({ json: answer(10), kind: 'moreRows' });

    expect(label()).toBe('Rows 1 - 3 of 10');
  });

  it('stays on its part when it gets the same data again', () => {
    const json = answer(8);
    create({ json, kind: 'answer' });
    click(next());

    show({ json, kind: 'answer' });

    expect(label()).toBe('Rows 4 - 6 of 8');
  });

  it('takes the row of parts away for a small result and moves its focus to the JSON', () => {
    create({ json: answer(8), kind: 'answer' });
    click(next());

    show({ json: answer(2), kind: 'answer' });

    expect(strip()).toBeNull();
    expect(text()).toBe(JSON.stringify(answer(2), null, 2));
    expect(document.activeElement).toBe(view().contentDOM);
  });

  it('is emptied when the query is stopped', () => {
    create({ json: answer(8), kind: 'answer' });

    show({ json: null, kind: 'answer' });

    expect(text()).toBe('');
    expect(strip()).toBeNull();
  });

  it('says once that the search covers only the rows shown, and keeps it open for the next part', () => {
    create({ json: answer(8), kind: 'answer' });
    expect(note()).toBeNull();

    openSearchPanel(view());
    fixture.detectChanges();

    expect(note()!.textContent).toBe('Search covers only the rows shown');
    expect(announce).toHaveBeenCalledExactlyOnceWith('Search covers only the rows shown', 'polite');

    click(next());
    expect(note()).not.toBeNull();
    expect(host().querySelector('.cm-search')).not.toBeNull();
  });

  it('has no note about the search over a whole result', () => {
    create({ json: answer(2), kind: 'answer' });

    openSearchPanel(view());
    fixture.detectChanges();

    expect(note()).toBeNull();
    expect(announce).not.toHaveBeenCalled();
  });

  it('keeps the words that a narrow panel hides for the screen reader', () => {
    create({ json: answer(8), kind: 'answer' });
    const shown = (width: number) => {
      strip()!.style.width = `${width + 16}px`;
      return ['.raw-parts-word', '.raw-parts-range', '.raw-parts-total']
        .filter(part => getComputedStyle(strip()!.querySelector(part)!).position !== 'absolute').length;
    };

    expect([245, 244, 200, 150].map(shown)).toEqual([3, 2, 1, 0]);
    expect(label()).toBe('Rows 1 - 3 of 8');
  });
});
