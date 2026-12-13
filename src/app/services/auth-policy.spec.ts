import { withRecentEnvironment } from '../../../shared/auth-policy';

describe('withRecentEnvironment', () => {
  const env = (name: string) => ({ url: `https://${name}.crm.dynamics.com`, name });

  it('puts the environment first', () => {
    expect(withRecentEnvironment([env('a'), env('b')], env('c'), 6).map(e => e.name)).toEqual(['c', 'a', 'b']);
  });

  it('moves an environment that is already listed instead of duplicating it', () => {
    expect(withRecentEnvironment([env('a'), env('b'), env('c')], env('b'), 6).map(e => e.name)).toEqual(['b', 'a', 'c']);
  });

  it('cuts the list to the limit', () => {
    const list = ['a', 'b', 'c', 'd', 'e', 'f'].map(env);
    const result = withRecentEnvironment(list, env('g'), 6);
    expect(result.length).toBe(6);
    expect(result.map(e => e.name)).toEqual(['g', 'a', 'b', 'c', 'd', 'e']);
  });

  it('uses 6 by default and does not change the input', () => {
    const list = ['a', 'b', 'c', 'd', 'e', 'f'].map(env);
    expect(withRecentEnvironment(list, env('g')).length).toBe(6);
    expect(list.length).toBe(6);
  });

  it('lets the caller decide what the same environment is', () => {
    const saved = { url: 'https://A.crm.dynamics.com', name: 'old' };
    const sameIgnoringCase = (a: { url: string; name: string }, b: { url: string; name: string }) => a.url.toLowerCase() === b.url.toLowerCase();
    expect(withRecentEnvironment([saved], env('a'), 6, sameIgnoringCase).map(e => e.name)).toEqual(['a']);
    expect(withRecentEnvironment([saved], env('a'), 6).length).toBe(2);
  });
});
