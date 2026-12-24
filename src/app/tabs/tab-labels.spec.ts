import { LabelledTab, TabLabels, fullLabel } from './tab-labels';

const environment = (name: string) =>
  ({ url: `https://${name}.example.com`, apiUrl: `https://${name}.example.com`, friendlyName: name, urlName: name });
const account = (name: string, username = `${name.split(' ')[0].toLowerCase()}@example.com`) =>
  ({ name, username, homeAccountId: username });
const tab = (id: string, env: string | null, user: string | null = null, username?: string): LabelledTab =>
  ({ id, environment: env ? environment(env) : null, account: user ? account(user, username) : null, isNew: false });

describe('TabLabels', () => {
  const full = (labels: TabLabels, tabs: LabelledTab[]) => [...labels.of(tabs).values()].map(fullLabel);

  it('names a tab after its environment', () => {
    expect(full(new TabLabels(), [tab('a', 'Contoso', 'Anna Lee'), tab('b', 'Fabrikam', 'Anna Lee')]))
      .toEqual(['Contoso', 'Fabrikam']);
  });

  it('names a tab without an environment by what it has', () => {
    expect(full(new TabLabels(), [{ ...tab('a', null), isNew: true }, { ...tab('b', null, 'Anna Lee'), isNew: true }, tab('c', null)]))
      .toEqual(['New tab', 'No environment', 'No environment']);
  });

  it('adds the first name when two users are in one environment', () => {
    expect(full(new TabLabels(), [tab('a', 'Contoso', 'Anna Lee'), tab('b', 'Contoso', 'Boris Kay')]))
      .toEqual(['Contoso · Anna', 'Contoso · Boris']);
  });

  it('takes the start of the username when the first names are equal', () => {
    const tabs = [tab('a', 'Contoso', 'Anna Lee', 'anna.lee@example.com'), tab('b', 'Contoso', 'Anna Kay', 'akay@example.com')];

    expect(full(new TabLabels(), tabs)).toEqual(['Contoso · anna.lee', 'Contoso · akay']);
  });

  it('numbers the tabs of one user, and keeps the numbers when another tab closes', () => {
    const labels = new TabLabels();
    const [a, b, c, d] = ['a', 'b', 'c', 'd'].map(id => tab(id, 'Contoso', 'Anna Lee'));

    expect(full(labels, [a, b, c])).toEqual(['Contoso', 'Contoso (2)', 'Contoso (3)']);
    expect(full(labels, [a, c])).toEqual(['Contoso', 'Contoso (3)']);
    expect(full(labels, [a, c, d])).toEqual(['Contoso', 'Contoso (3)', 'Contoso (2)']);
  });

  it('keeps the user and the number apart, since only the user may be dropped from the strip', () => {
    const tabs = [tab('a', 'Contoso', 'Anna Lee'), tab('b', 'Contoso', 'Boris Kay'), tab('c', 'Contoso', 'Anna Lee')];

    expect(new TabLabels().of(tabs).get('c')).toEqual({ name: 'Contoso', user: ' · Anna', number: ' (2)' });
  });

  it('gives a new number to a tab that moves to another environment', () => {
    const labels = new TabLabels();
    labels.of([tab('a', 'Contoso', 'Anna Lee'), tab('b', 'Contoso', 'Anna Lee')]);

    expect(full(labels, [tab('a', 'Contoso', 'Anna Lee'), tab('b', 'Fabrikam', 'Anna Lee')])).toEqual(['Contoso', 'Fabrikam']);
  });
});
