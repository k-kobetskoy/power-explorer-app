import {
  ANY_PROPERTIES, ColumnProperties, ListFilterView, TableProperties, filterName, filteredEmptyText, hasListedColumnsOnly, hiddenColumns,
  hiddenTables, toSolutionContent, touches
} from './list-filter';

const TABLE = 1;
const COLUMN = 2;

const table = (logicalName: string, changes: Partial<TableProperties> = {}): TableProperties =>
  ({ logicalName, metadataId: `${logicalName}-id`, custom: false, managed: false, advancedFind: true, ...changes });

const column = (logicalName: string, changes: Partial<ColumnProperties> = {}): ColumnProperties =>
  ({ logicalName, metadataId: `${logicalName}-id`, custom: false, managed: false, advancedFind: true, alwaysShown: false, ...changes });

const names = (set: ReadonlySet<string>) => [...set].sort();

describe('list filter rules (PER-358)', () => {
  const tables = [table('account'), table('contact'), table('new_pet', { custom: true }), table('task', { managed: true })];
  const columns = [
    column('accountid', { alwaysShown: true }), column('name', { alwaysShown: true }), column('telephone1'),
    column('new_code', { custom: true }), column('fax', { advancedFind: false })
  ];

  describe('what a solution holds', () => {
    // account: whole table (behavior 0); contact: some columns (1); task: the table itself only (2)
    const content = toSolutionContent([
      { objectid: 'ACCOUNT-ID', componenttype: TABLE, rootcomponentbehavior: 0 },
      { objectid: 'contact-id', componenttype: TABLE, rootcomponentbehavior: 1 },
      { objectid: 'task-id', componenttype: TABLE, rootcomponentbehavior: 2 },
      { objectid: 'TELEPHONE1-ID', componenttype: COLUMN }
    ]);

    it('lets a table through when it is in the solution, whatever its behavior', () => {
      expect(names(hiddenTables(tables, ANY_PROPERTIES, content))).toEqual(['new_pet']);
    });

    it('gives a table with behavior 0 all its columns', () => {
      expect(hasListedColumnsOnly(content, 'account-id')).toBe(false);
      expect(names(hiddenColumns(columns, ANY_PROPERTIES, content, false))).toEqual([]);
    });

    it('gives a table with behavior 1 or 2 only the columns of the solution, and always the key and the name', () => {
      expect(hasListedColumnsOnly(content, 'Contact-ID')).toBe(true);
      expect(hasListedColumnsOnly(content, 'task-id')).toBe(true);
      expect(names(hiddenColumns(columns, ANY_PROPERTIES, content, true))).toEqual(['fax', 'new_code']);
    });

    it('gives a table that is not in the solution all its columns', () => {
      expect(hasListedColumnsOnly(content, 'new_pet-id')).toBe(false);
    });

    it('takes behavior 0 of any solution of a publisher', () => {
      const merged = toSolutionContent([
        { objectid: 'account-id', componenttype: TABLE, rootcomponentbehavior: 1 },
        { objectid: 'account-id', componenttype: TABLE, rootcomponentbehavior: 0 },
        { objectid: 'contact-id', componenttype: TABLE, rootcomponentbehavior: 2 }
      ]);

      expect(hasListedColumnsOnly(merged, 'account-id')).toBe(false);
      expect(hasListedColumnsOnly(merged, 'contact-id')).toBe(true);
    });
  });

  it('adds the properties to the solution with "and"', () => {
    const content = toSolutionContent([
      { objectid: 'account-id', componenttype: TABLE, rootcomponentbehavior: 0 },
      { objectid: 'new_pet-id', componenttype: TABLE, rootcomponentbehavior: 0 }
    ]);

    expect(names(hiddenTables(tables, { ...ANY_PROPERTIES, type: 'custom' }, content))).toEqual(['account', 'contact', 'task']);
    expect(names(hiddenColumns(columns, { ...ANY_PROPERTIES, type: 'custom', advancedFind: 'yes' }, content, false)))
      .toEqual(['fax', 'telephone1']);
  });

  it('keeps the properties of tables and of columns apart', () => {
    const choice = { source: null, tables: { ...ANY_PROPERTIES, managed: 'yes' as const }, columns: ANY_PROPERTIES };

    expect(touches(choice, 'tables')).toBe(true);
    expect(touches(choice, 'columns')).toBe(false);
  });

  it('names the filter by the source and the properties of the kind of list', () => {
    const source = { kind: 'solution' as const, id: 'id', name: 'Contoso Core' };
    const choice = { source, tables: { ...ANY_PROPERTIES, type: 'custom' as const }, columns: ANY_PROPERTIES };

    expect(filterName(choice, 'tables')).toBe('Contoso Core, custom');
    expect(filterName(choice, 'columns')).toBe('Contoso Core');
    expect(filterName({ ...choice, source: null, tables: { type: 'custom', managed: 'no', advancedFind: 'any' } }, 'tables'))
      .toBe('Custom, unmanaged');
  });

  describe('the text of a list that the filter left empty', () => {
    const view = (changes: Partial<ListFilterView>): ListFilterView =>
      ({ status: 'on', name: 'Contoso Core', shortName: 'Contoso Core', hidden: 2, search: 'lead', empty: true, ...changes });

    it('says what was searched and how many matches the filter hides', () => {
      expect(filteredEmptyText(view({}), 'entity')).toBe('No entity matches "lead" in Contoso Core. The filter hides 2 that do.');
      expect(filteredEmptyText(view({ hidden: 1 }), 'relationship'))
        .toBe('No relationship matches "lead" in Contoso Core. The filter hides 1 that does.');
    });

    it('says that all of them are hidden while nothing is typed', () => {
      expect(filteredEmptyText(view({ search: '', hidden: 1200 }), 'column')).toBe('Contoso Core hides all 1,200 columns.');
    });

    it('is empty when the filter is not the reason', () => {
      expect(filteredEmptyText(view({ hidden: 0 }), 'entity')).toBe('');
      expect(filteredEmptyText(view({ empty: false }), 'entity')).toBe('');
      expect(filteredEmptyText(null, 'entity')).toBe('');
    });
  });
});
