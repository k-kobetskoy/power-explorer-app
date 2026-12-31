import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideQueryBuilderTesting } from '../../../services/query-builder-test-providers';
import { TestNode, TestQuery, testQuery } from '../../../services/query-testing';
import { SqlOptionsFieldComponent } from './sql-options-field.component';

describe('SqlOptionsFieldComponent', () => {
  let fixture: ComponentFixture<SqlOptionsFieldComponent>;
  let el: HTMLElement;
  let query: TestQuery;
  let fetch: TestNode;

  async function setup(options?: string): Promise<void> {
    TestBed.configureTestingModule({ imports: [SqlOptionsFieldComponent], providers: provideQueryBuilderTesting() });
    query = testQuery();
    fetch = query.root;
    if (options !== undefined) fetch.setAttribute('options', options);
    fixture = TestBed.createComponent(SqlOptionsFieldComponent);
    fixture.componentRef.setInput('nodeId', fetch.id);
    el = fixture.nativeElement;
    await settle();
  }

  async function settle(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
  }

  async function choose(...values: string[]): Promise<void> {
    fixture.componentInstance.selection.setValue(values);
    await settle();
  }

  const chips = () => Array.from(el.querySelectorAll('li')).map(chip =>
    Array.from(chip.querySelectorAll('.chip-text, .chip-code')).map(part => part.textContent!.trim()).join(' '));
  const count = () => el.querySelector('.fl-select-count')!.textContent!.trim();
  const checked = () => fixture.componentInstance.selection.value;

  it('shows the values of the query, marks the unknown one and leaves the query as it is', async () => {
    await setup('LoopJoin, Mine,ForceOrder');

    expect(chips()).toEqual(['LoopJoin', 'Mine not in the list', 'ForceOrder']);
    expect(count()).toBe('3 selected');
    expect(checked()).toEqual(['ForceOrder', 'LoopJoin']);
    expect(fetch.value('options')).toBe('LoopJoin, Mine,ForceOrder');
  });

  it('adds a checked value at the end and keeps the order, the spaces and the unknown values', async () => {
    await setup('LoopJoin, Mine');

    await choose('LoopJoin', 'HashJoin');

    expect(fetch.value('options')).toBe('LoopJoin, Mine,HashJoin');
  });

  it('removes an unchecked value and nothing else', async () => {
    await setup('LoopJoin,Mine,ForceOrder');

    await choose('ForceOrder');

    expect(fetch.value('options')).toBe('Mine,ForceOrder');
  });

  it('removes the value of a chip only', async () => {
    await setup('LoopJoin,Mine,LoopJoin');

    el.querySelectorAll<HTMLButtonElement>('.chip-remove')[2].click();
    await settle();

    expect(fetch.value('options')).toBe('LoopJoin,Mine');
  });

  it('removes the attribute with the last value', async () => {
    await setup('ForceOrder');

    await choose();

    expect(fetch.value('options')).toBeUndefined();
    expect(count()).toBe('');
  });

  it('removes all values with one button', async () => {
    await setup('ForceOrder,Mine');

    el.querySelector<HTMLButtonElement>('button[aria-label="Remove all values"]')!.click();
    await settle();

    expect(fetch.value('options')).toBeUndefined();
    expect(el.querySelector('button[aria-label="Remove all values"]')).toBeNull();
  });

  it('keeps the note with the field', async () => {
    await setup();

    const trigger = el.querySelector('[data-slot="select-trigger"]')!;
    expect(trigger.getAttribute('aria-describedby')).toContain('root-options-note');
    expect(el.querySelector('#root-options-note')!.textContent).toContain('Microsoft support');
  });
});
