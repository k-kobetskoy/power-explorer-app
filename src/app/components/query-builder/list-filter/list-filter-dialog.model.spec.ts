import { ANY_PROPERTIES, EMPTY_CHOICE } from '../models/list-filter';
import { Solution } from '../services/entity-services/solution-entity.service';
import { SOURCE_LIMIT, canApply, foundOptions, namedOption, sourceOptions, tableCountText } from './list-filter-dialog.model';

const publisher = { id: 'p1', name: 'Contoso', uniqueName: 'contoso' };
const solution = (name: string, changes: Partial<Solution> = {}): Solution =>
  ({ id: `${name}-id`, name, uniqueName: name.toLowerCase().replace(/ /g, '_'), managed: false, publisher, ...changes });

describe('list filter dialog (PER-358)', () => {
  const solutions = [solution('Sales'), solution('Core Base', { managed: true }), solution('Other', { publisher: null })];

  it('sorts the solutions by title, and lists a publisher once', () => {
    expect(sourceOptions(solutions, 'solution').map(option => option.name)).toEqual(['Core Base', 'Other', 'Sales']);
    expect(sourceOptions(solutions, 'publisher')).toEqual([{ ...publisher, managed: false }]);
  });

  it('searches both names, and puts the chosen one first while nothing is typed', () => {
    const options = sourceOptions(solutions, 'solution');

    expect(foundOptions(options, { text: 'core_b', typing: true }, undefined).shown.map(option => option.name)).toEqual(['Core Base']);
    expect(foundOptions(options, { text: 'Sales', typing: false }, 'Sales-id').shown.map(option => option.name))
      .toEqual(['Sales', 'Core Base', 'Other']);
  });

  it('shows the first ones and says that there are more', () => {
    const many = sourceOptions(Array.from({ length: SOURCE_LIMIT + 1 }, (_, index) => solution(`Solution ${index}`)), 'solution');

    const found = foundOptions(many, { text: '', typing: false }, undefined);

    expect(found.shown.length).toBe(SOURCE_LIMIT);
    expect(found.more).toBe(true);
  });

  it('takes a typed name by the title or the unique name', () => {
    const options = sourceOptions(solutions, 'solution');

    expect(namedOption(options, ' core base ')?.name).toBe('Core Base');
    expect(namedOption(options, 'CORE_BASE')?.name).toBe('Core Base');
    expect(namedOption(options, 'core')).toBeUndefined();
  });

  it('applies a new or changed choice, and a choice that is off as it is', () => {
    const choice = { ...EMPTY_CHOICE, tables: { ...ANY_PROPERTIES, type: 'custom' as const } };

    expect(canApply(EMPTY_CHOICE, undefined)).toBe(false);
    expect(canApply(choice, undefined)).toBe(true);
    expect(canApply(choice, { ...choice, on: true })).toBe(false);
    expect(canApply(choice, { ...choice, on: false })).toBe(true);
    expect(canApply({ ...choice, columns: { ...ANY_PROPERTIES, managed: 'no' } }, { ...choice, on: true })).toBe(true);
  });

  it('counts the tables that pass', () => {
    expect(tableCountText(1032, 1032)).toBe('All 1,032 tables');
    expect(tableCountText(1032, 5)).toBe('5 of 1,032 tables');
    expect(tableCountText(1032, 0)).toBe('No table passes this filter');
  });
});
