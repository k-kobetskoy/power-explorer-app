import { SAVED_TAB_PREFIX, SavedTab, TabStorage } from './tab-storage';

describe('TabStorage', () => {
  const tab = (position: number): SavedTab => ({ position, shownAt: 1, screen: 'builder', xml: '<fetch />' });
  const put = (id: string, value: string) => localStorage.setItem(SAVED_TAB_PREFIX + id, value);
  const stored = () => Object.keys(localStorage).filter(key => key.startsWith(SAVED_TAB_PREFIX)).sort();

  let storage: TabStorage;

  beforeEach(() => {
    localStorage.clear();
    storage = new TabStorage();
  });

  it('reads the tabs in their order, with what was written', () => {
    storage.write('second', tab(1));
    storage.write('first', { ...tab(0), unparsed: '<fetch' });

    expect([...storage.read()]).toEqual([['first', { ...tab(0), unparsed: '<fetch' }], ['second', tab(1)]]);
  });

  it('removes what it cannot read and keeps the rest, without logging the text', () => {
    const logged = [vi.spyOn(console, 'warn'), vi.spyOn(console, 'error'), vi.spyOn(console, 'log')];
    storage.write('good', tab(0));
    put('text', '<fetch secret');
    put('null', 'null');
    put('list', '[]');
    put('screen', JSON.stringify({ ...tab(1), screen: 'loading' }));
    put('query', JSON.stringify({ ...tab(2), xml: 5 }));
    put('place', JSON.stringify({ ...tab(3), position: 'first' }));
    put('unparsed', JSON.stringify({ ...tab(4), unparsed: {} }));
    put('not an id', JSON.stringify(tab(5)));

    expect([...storage.read().keys()]).toEqual(['good']);
    expect(stored()).toEqual([SAVED_TAB_PREFIX + 'good']);
    for (const spy of logged) {
      expect(spy).not.toHaveBeenCalled();
    }
  });

  it('keeps the saved query of a tab, and reads an entry of a version that had none (PER-349)', () => {
    storage.write('linked', { ...tab(0), savedQuery: { id: 'query', revision: 2 } });
    put('older', JSON.stringify(tab(1)));
    put('broken', JSON.stringify({ ...tab(2), savedQuery: { id: 5 } }));

    expect([...storage.read().values()]).toEqual([{ ...tab(0), savedQuery: { id: 'query', revision: 2 } }, tab(1), tab(2)]);
  });

  it('works on when the storage is full, and says so once', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => { });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('secret', 'QuotaExceededError');
    });

    storage.write('first', tab(0));
    storage.write('second', tab(1));

    expect(warn.mock.calls).toEqual([['Could not save a tab:', 'QuotaExceededError']]);
  });

  it('removes the entry of one tab only', () => {
    storage.write('first', tab(0));
    storage.write('second', tab(1));

    storage.remove('first');

    expect(stored()).toEqual([SAVED_TAB_PREFIX + 'second']);
  });
});
