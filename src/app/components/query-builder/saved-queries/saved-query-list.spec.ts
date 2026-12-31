import { ListFilter, ListModel, dateLabel, folderScope, listModel } from './saved-query-list';
import { CONTOSO, FABRIKAM, saved } from './saved-query-testing';

const queries = [
  saved('Deals', { folder: 'Sales' }),
  saved('Accounts'),
  saved('Quotes', { folder: 'sales', environment: null }),
  saved('Fabrikam deals', { folder: 'Sales', environment: FABRIKAM }),
  saved('Cases', { folder: 'Support', environment: FABRIKAM })
];

const filter = (more: Partial<ListFilter> = {}): ListFilter => ({ current: CONTOSO, all: false, search: '', ...more });

const rows = (model: ListModel) => model.groups.flatMap(group => group.folders.map(folder =>
  [group.environment?.name, folder.heading, folder.queries.map(query => query.name).join(' + ')].filter(Boolean).join(' | ')));

describe('the list of saved queries', () => {
  it('shows the queries of the environment of the tab and those of every environment', () => {
    const model = listModel(queries, filter());

    expect(rows(model)).toEqual(['No folder | Accounts', 'Sales | Deals + Quotes']);
    expect(model).toMatchObject({ all: false, shown: 3, elsewhere: 2 });
  });

  it('groups all by environment: the current one first, then by name, any environment last', () => {
    const model = listModel(queries, filter({ all: true }));

    expect(rows(model)).toEqual([
      'Contoso Dev | No folder | Accounts',
      'Contoso Dev | Sales | Deals',
      'Fabrikam | Sales | Fabrikam deals',
      'Fabrikam | Support | Cases',
      'Any environment | sales | Quotes'
    ]);
    expect(model.groups.map(group => group.environment!.address))
      .toEqual(['contoso.crm.dynamics.com', 'fabrikam.crm.dynamics.com', '']);
    expect(model.groups[0].folders[1].label).toBe('Contoso Dev, Sales');
  });

  it('shows all to a tab without an environment', () => {
    const model = listModel(queries, filter({ current: null }));

    expect(model).toMatchObject({ all: true, shown: 5, elsewhere: 0 });
  });

  it('searches names and folders, and counts what other environments have', () => {
    expect(rows(listModel(queries, filter({ search: ' SALES ' })))).toEqual(['Sales | Deals + Quotes']);
    expect(listModel(queries, filter({ search: 'cases' }))).toMatchObject({ shown: 0, elsewhere: 1, groups: [] });
  });

  it('has no folder headings without folders', () => {
    expect(listModel([saved('Accounts')], filter()).groups[0].folders[0].heading).toBeNull();
  });
});

describe('an action on a folder', () => {
  const names = (members: { name: string }[]) => members.map(query => query.name);

  it('in This environment touches the current environment and every environment, hidden rows too', () => {
    const scope = folderScope(queries, queries[0], filter({ search: 'deals' }));

    expect(names(scope.members)).toEqual(['Deals', 'Quotes']);
    expect(scope).toMatchObject({ everywhere: 1, hidden: 1, elsewhere: true });
    expect(scope.environments).toEqual([CONTOSO, null]);
  });

  it('in All touches the folder of the environment of the row only', () => {
    const scope = folderScope(queries, queries[3], filter({ all: true }));

    expect(names(scope.members)).toEqual(['Fabrikam deals']);
    expect(scope).toMatchObject({ everywhere: 0, hidden: 0, elsewhere: true, environments: [FABRIKAM] });
  });

  it('knows when no other environment has the folder', () => {
    expect(folderScope(queries, queries[4], filter({ all: true })).elsewhere).toBe(false);
  });
});

describe('the date of a row', () => {
  it('has the year only for another year', () => {
    const now = new Date(2026, 11, 27);

    expect(dateLabel(new Date(2026, 11, 8).getTime(), now)).toBe('Dec 8');
    expect(dateLabel(new Date(2025, 10, 30).getTime(), now)).toBe('Nov 30, 2025');
  });
});
