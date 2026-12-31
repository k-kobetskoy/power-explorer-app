import { ViewList, ViewModel, isDefaultView, noViewsText, orderViews, viewTypeLabel, viewsByName, viewsOfGroup } from './view-list';

const view = (name: string, overrides: Partial<ViewModel> = {}): ViewModel =>
  ({ id: name, name, description: '', personal: false, queryType: 0, isDefault: false, ...overrides });

const names = (views: ViewModel[]) => views.map(other => other.name);

describe('list of views (PER-348)', () => {
  const views = [
    view('Quick Find Accounts', { queryType: 4, isDefault: true }),
    view('Inactive'),
    view('Zeta', { personal: true }),
    view('Active', { isDefault: true }),
    view('Associated', { queryType: 2, isDefault: true }),
    view('all of mine', { personal: true })
  ];

  it('puts personal views first, then the default view, the other public ones and the service ones', () => {
    expect(names(orderViews(views)))
      .toEqual(['all of mine', 'Zeta', 'Active', 'Inactive', 'Associated', 'Quick Find Accounts']);
  });

  it('marks only a public view as the default one', () => {
    expect(views.filter(isDefaultView).map(other => other.name)).toEqual(['Active']);
  });

  it('names the service types only', () => {
    expect([0, 1, 2, 4, 64].map(queryType => viewTypeLabel(view('x', { queryType }))))
      .toEqual([null, 'Advanced Find', 'Associated', 'Quick Find', 'Lookup']);
    expect(viewTypeLabel(view('mine', { personal: true, queryType: 1 }))).toBeNull();
  });

  it('filters by group and by a part of the name in any case', () => {
    expect(names(viewsOfGroup(views, 'personal'))).toEqual(['Zeta', 'all of mine']);
    expect(viewsOfGroup(views, 'system').length).toBe(4);
    expect(viewsOfGroup(views, 'all')).toEqual(views);
    expect(names(viewsByName(views, ' ACT '))).toEqual(['Inactive', 'Active']);
  });

  it.each([
    [{ views: [] }, 'all', '', 'This table has no views to open.'],
    [{ views: [view('Active')] }, 'personal', '', 'This table has no personal views.'],
    [{ views: [view('Mine', { personal: true })] }, 'system', '', 'This table has no system views.'],
    [{ views: [view('Active')] }, 'personal', 'zzz', 'This table has no personal views.'],
    [{ views: [view('Active')] }, 'all', 'zzz', 'No views match “zzz”.'],
    [{ views: [view('Active')] }, 'all', '', null],
    // The list that failed says nothing about what the table has
    [{ views: [], systemError: 'No access' }, 'all', '', null],
    [{ views: [], personalError: 'No access' }, 'personal', '', null],
    [{ views: [], personalError: 'No access' }, 'system', '', 'This table has no system views.']
  ] as [ViewList, 'all' | 'personal' | 'system', string, string | null][])(
    'says why %j has no rows in "%s" for "%s"', (list, group, search, text) => {
      expect(noViewsText(list, group, search)).toBe(text);
    });
});
