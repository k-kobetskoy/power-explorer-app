import { matchesSearch } from './environment-search';

describe('environment search', () => {
  const environment = {
    url: 'https://contoso.crm4.dynamics.com',
    apiUrl: 'https://contoso.api.crm4.dynamics.com',
    friendlyName: 'Sales Test',
    urlName: 'contoso',
    uniqueName: 'unq7f3',
    id: 'AB12CD34-0000-0000-0000-000000000000'
  };

  for (const term of ['', '  ', 'sales', 'UNQ7', 'toso', 'ab12cd34', 'crm4.dynamics', ' Test ']) {
    it(`matches "${term}"`, () => expect(matchesSearch(environment, term)).toBeTrue());
  }

  it('does not match what is in none of the fields', () => {
    expect(matchesSearch(environment, 'production')).toBeFalse();
  });

  it('works for a saved environment, which has no id or unique name', () => {
    const { url, apiUrl, friendlyName, urlName } = environment;

    expect(matchesSearch({ url, apiUrl, friendlyName, urlName }, 'sales')).toBeTrue();
    expect(matchesSearch({ url, apiUrl, friendlyName, urlName }, 'unq7')).toBeFalse();
  });
});
