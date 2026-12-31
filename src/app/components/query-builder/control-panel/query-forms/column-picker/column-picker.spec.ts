import { AttributeModel } from 'src/app/models/incoming/attrubute/attribute-model';
import { ModelNode, createNode } from '../../../core/model-node';
import {
  PickerRow, appliedAnnouncement, changesOf, changesSummary, columnsInQuery, headerState, lostSettingsOf, marksOf, pickerRows,
  toggled, toggledVisible, visibleRows
} from './column-picker';

const column = (logicalName: string, displayName: string, required?: boolean): AttributeModel =>
  ({ logicalName, displayName, attributeType: 'String', ...(required && { required }) });

const COLUMNS = [
  column('websiteurl', 'Website'),
  column('name', 'Account Name', true),
  column('accountnumber', 'Account Number'),
  column('revenue', 'Annual Revenue'),
  column('telephone1', 'Main Phone')
];

let nextId = 0;
const attribute = (values: Record<string, string>, extra: { disabled?: boolean; comment?: string } = {}): ModelNode =>
  createNode(`a${nextId++}`, 'attribute', {
    attributes: Object.entries(values).map(([name, value]) => ({ name, value })),
    disabled: extra.disabled,
    ...(extra.comment && { comments: { before: [extra.comment], after: [], inside: [] } })
  });

const entity = createNode('entity', 'entity', {
  children: [
    attribute({ name: 'Name' }, { disabled: true }),
    attribute({ name: 'revenue', alias: 'total', aggregate: 'sum' }),
    attribute({ name: 'revenue' }, { comment: ' twice ' }),
    attribute({ name: 'accountnumber', groupby: 'true' }),
    attribute({ name: 'oldcolumn' }),
    attribute({})
  ]
});

const rows = pickerRows(COLUMNS, columnsInQuery(entity));
const rowOf = (key: string): PickerRow => rows.find(row => row.key === key)!;
const keys = (list: readonly PickerRow[]): string[] => list.map(row => row.key);
const inQuery = new Set(keys(rows.filter(row => row.inQuery)));

describe('column picker rows', () => {
  it('lists a column that is not in the list of the table first, then the rest by logical name', () => {
    expect(keys(rows)).toEqual(['oldcolumn', 'accountnumber', 'name', 'revenue', 'telephone1', 'websiteurl']);
    expect(rowOf('oldcolumn').known).toBe(false);
    expect(rowOf('name').inQuery!.name).toBe('Name');
  });

  it('leaves out what the list filter hides, but never a column of the query (PER-358)', () => {
    expect(keys(visibleRows(rows, { filteredOut: new Set(['name', 'revenue', 'telephone1']) })))
      .toEqual(['oldcolumn', 'accountnumber', 'name', 'revenue', 'websiteurl']);
  });

  it('puts the best matches of a search first', () => {
    expect(keys(visibleRows(rows, { search: 'na' }))).toEqual(['name']);
    expect(keys(visibleRows(rows, { search: 'account' }))).toEqual(['accountnumber', 'name']);
    expect(keys(visibleRows(rows, { search: 'phone' }))).toEqual(['telephone1']);
    expect(keys(visibleRows(rows, { search: 'nothing' }))).toEqual([]);
  });

  it('narrows the list with every filter and hides an unlisted column', () => {
    expect(keys(visibleRows(rows, { requiredOnly: true }))).toEqual(['name']);
    const onForms = new Set(['name', 'revenue', 'oldcolumn']);
    expect(keys(visibleRows(rows, { onForms }))).toEqual(['name', 'revenue']);
    expect(keys(visibleRows(rows, { onForms, inViews: new Set(['revenue', 'telephone1']) }))).toEqual(['revenue']);
  });

  it('shows the columns of "Selected", the unlisted one too', () => {
    expect(keys(visibleRows(rows, { only: inQuery }))).toEqual(['oldcolumn', 'accountnumber', 'name', 'revenue']);
  });
});

describe('column picker ticks', () => {
  it('has nothing to change while the ticks are those of the query', () => {
    expect(changesOf(rows, inQuery)).toEqual({ add: [], remove: [] });
  });

  it('adds by name and removes what was unticked, never an unlisted column', () => {
    const ticked = new Set(['websiteurl', 'telephone1', 'name']);

    expect(changesOf(rows, ticked)).toEqual({ add: ['telephone1', 'websiteurl'], remove: ['accountnumber', 'revenue'] });
    expect(toggled(ticked, rowOf('oldcolumn'))).toEqual(ticked);
  });

  it('ticks all visible columns, or unticks them when all are ticked, and leaves the hidden ones', () => {
    const visible = visibleRows(rows, { search: 'account' });
    const ticked = new Set(['name', 'websiteurl']);

    expect(headerState(visible, ticked)).toBe('some');
    const all = toggledVisible(visible, ticked);
    expect([...all].sort()).toEqual(['accountnumber', 'name', 'websiteurl']);
    expect(headerState(visible, all)).toBe('all');
    expect([...toggledVisible(visible, all)]).toEqual(['websiteurl']);
    expect(headerState([rowOf('oldcolumn')], all)).toBe('none');
  });
});

describe('column picker marks and warnings', () => {
  it('marks what a column carries, three marks at most', () => {
    expect(marksOf(rowOf('name'), inQuery).shown).toEqual([{ text: 'off' }]);
    expect(marksOf(rowOf('telephone1'), new Set(['telephone1'])).shown).toEqual([{ text: 'new' }]);
    expect(marksOf(rowOf('telephone1'), inQuery).shown).toEqual([]);

    const revenue = marksOf(rowOf('revenue'), new Set());
    expect(revenue.shown).toEqual([{ text: 'alias' }, { text: '2×' }, { text: 'removed', removed: true }]);
    expect(revenue.more).toBe(2);
    expect(revenue.all).toBe('alias, 2×, sum, comment, removed');
  });

  it('tells what Apply would lose with an unticked column', () => {
    expect(lostSettingsOf(rows, new Set())).toEqual([
      { key: 'accountnumber', name: 'accountnumber', text: 'Group by' },
      { key: 'revenue', name: 'revenue', text: '2 nodes: alias total; sum; comment' }
    ]);
    expect(lostSettingsOf(rows, inQuery)).toEqual([]);
  });

  it('words the summary and the announcement', () => {
    expect(changesSummary({ add: ['a', 'b'], remove: ['c'] })).toBe('2 to add, 1 to remove');
    expect(changesSummary({ add: [], remove: [] })).toBe('No changes');
    expect(appliedAnnouncement({ add: ['a', 'b'], remove: ['c'] })).toBe('2 columns added, 1 removed');
    expect(appliedAnnouncement({ add: ['a'], remove: [] })).toBe('1 column added');
    expect(appliedAnnouncement({ add: [], remove: ['c', 'd'] })).toBe('2 columns removed');
  });
});
