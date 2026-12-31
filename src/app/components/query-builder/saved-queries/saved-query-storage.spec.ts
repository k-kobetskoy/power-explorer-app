import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import {
  FolderTakenError, NameTakenError, NewQuery, QueryChangedError, QueryGoneError, SAVED_QUERY_DATABASE, SavedQueryStorage,
  StorageFullError
} from './saved-query-storage';
import { CONTOSO, FABRIKAM, deleteSavedQueries, imported } from './saved-query-testing';

const query = (name: string, more: Partial<NewQuery> = {}): NewQuery =>
  ({ name, folder: '', environment: CONTOSO, xml: '<fetch><entity name="account" /></fetch>', ...more });

describe('SavedQueryStorage', () => {
  let storage: SavedQueryStorage;

  beforeEach(async () => {
    await deleteSavedQueries();
    storage = TestBed.inject(SavedQueryStorage);
  });

  const names = async () => (await storage.list()).map(saved => `${saved.folder}/${saved.name}`).sort();

  it('keeps what was saved, with an id and the first revision', async () => {
    const saved = await storage.create(query('Deals', { folder: 'Sales' }));

    expect(saved.id).toBeTruthy();
    expect(saved.revision).toBe(1);
    expect(await storage.list()).toEqual([saved]);
  });

  describe('a taken name', () => {
    it('is refused inside one environment and folder, whatever the case', async () => {
      const first = await storage.create(query('Deals', { folder: 'Sales' }));

      await expect(storage.create(query('DEALS', { folder: 'sales' }))).rejects.toThrow(NameTakenError);
      expect(await storage.list()).toEqual([first]);
    });

    it('is free in another folder, in another environment and without an environment', async () => {
      await storage.create(query('Deals', { folder: 'Sales' }));

      await storage.create(query('Deals'));
      await storage.create(query('Deals', { folder: 'Sales', environment: FABRIKAM }));
      await storage.create(query('Deals', { folder: 'Sales', environment: null }));

      expect(await storage.list()).toHaveLength(4);
    });

    it('is replaced only for the query the user agreed to replace', async () => {
      const first = await storage.create(query('Deals'));

      await expect(storage.create(query('Deals'), 'another-id')).rejects.toThrow(NameTakenError);
      const replaced = await storage.create(query('deals', { xml: '<fetch />' }), first.id);

      expect(replaced).toMatchObject({ id: first.id, revision: 2, name: 'deals', xml: '<fetch />' });
      expect(await storage.list()).toEqual([replaced]);
    });

    it('is refused on rename and on move', async () => {
      await storage.create(query('Deals', { folder: 'Sales' }));
      const other = await storage.create(query('Cases'));

      await expect(storage.place(other.id, { name: 'deals', folder: 'Sales', environment: CONTOSO })).rejects.toThrow(NameTakenError);
    });
  });

  it('gives a folder the spelling it has already', async () => {
    await storage.create(query('Deals', { folder: 'Sales' }));

    const saved = await storage.create(query('Quotes', { folder: 'SALES' }));

    expect(saved.folder).toBe('Sales');
  });

  describe('the revision', () => {
    it('goes up with a new text', async () => {
      const saved = await storage.create(query('Deals'));

      const updated = await storage.update(saved.id, 1, '<fetch top="1" />');

      expect(updated).toMatchObject({ revision: 2, xml: '<fetch top="1" />', environment: CONTOSO });
    });

    it('refuses a text written over one the caller has not seen', async () => {
      const saved = await storage.create(query('Deals'));
      await storage.update(saved.id, 1, '<fetch top="1" />');

      await expect(storage.update(saved.id, 1, '<fetch top="2" />')).rejects.toThrow(QueryChangedError);
      expect((await storage.list())[0].xml).toBe('<fetch top="1" />');
    });

    it('stays on rename, so the tab of the query can still save', async () => {
      const saved = await storage.create(query('Deals'));

      await storage.place(saved.id, { name: 'Open deals', folder: 'Sales', environment: null });

      expect(await storage.update(saved.id, 1, '<fetch />')).toMatchObject({ revision: 2, name: 'Open deals', environment: null });
    });

    it('cannot be written to a deleted query', async () => {
      const saved = await storage.create(query('Deals'));
      await storage.remove([saved.id]);

      await expect(storage.update(saved.id, 1, '<fetch />')).rejects.toThrow(QueryGoneError);
    });
  });

  describe('without free space', () => {
    const fill = () => vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => {
      throw new DOMException('Full', 'QuotaExceededError');
    });

    it('says so, and keeps what was there', async () => {
      const saved = await storage.create(query('Deals'));
      fill();

      await expect(storage.create(query('Cases'))).rejects.toThrow(StorageFullError);
      await expect(storage.update(saved.id, 1, '<fetch />')).rejects.toThrow(StorageFullError);
      expect(await storage.list()).toEqual([saved]);
    });

    it('imports nothing, not even what had room', async () => {
      const put = IDBObjectStore.prototype.put;
      let calls = 0;
      vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, value: unknown) {
        if (++calls > 1) throw new DOMException('Full', 'QuotaExceededError');
        return put.call(this, value);
      });

      await expect(storage.import([imported('One'), imported('Two')], 'keep')).rejects.toThrow(StorageFullError);
      expect(await storage.list()).toEqual([]);
    });
  });

  describe('delete and Undo', () => {
    it('brings the query back as it was', async () => {
      const saved = await storage.create(query('Deals'));
      const removed = await storage.remove([saved.id]);

      await storage.restore(removed);

      expect(await storage.list()).toEqual([saved]);
    });

    it('gives it another name when its name was taken meanwhile', async () => {
      const removed = await storage.remove([(await storage.create(query('Deals'))).id]);
      await storage.create(query('Deals'));

      await storage.restore(removed);

      expect(await names()).toEqual(['/Deals', '/Deals (2)']);
    });
  });

  describe('renaming a folder', () => {
    it('renames the queries it is given only', async () => {
      const here = await storage.create(query('Deals', { folder: 'Sales' }));
      await storage.create(query('Quotes', { folder: 'Sales', environment: FABRIKAM }));

      await storage.renameFolder([here.id], 'Won', [CONTOSO]);

      expect(await names()).toEqual(['Sales/Quotes', 'Won/Deals']);
    });

    it('refuses a name that a folder of an affected environment has', async () => {
      const here = await storage.create(query('Deals', { folder: 'Sales' }));
      await storage.create(query('Cases', { folder: 'Support', environment: null }));

      await expect(storage.renameFolder([here.id], 'support', [CONTOSO, null])).rejects.toThrow(FolderTakenError);
      await storage.renameFolder([here.id], 'support', [CONTOSO]);

      expect(await names()).toEqual(['Support/Cases', 'support/Deals']);
    });

    it('can change the case of the name', async () => {
      const here = await storage.create(query('Deals', { folder: 'sales' }));

      await storage.renameFolder([here.id], 'Sales', [CONTOSO]);

      expect(await names()).toEqual(['Sales/Deals']);
    });
  });

  it('tells about changes, its own and those of another page', async () => {
    const own = firstValueFrom(storage.changes$);
    await storage.create(query('Deals'));
    await own;

    const other = firstValueFrom(storage.changes$);
    const page = new BroadcastChannel('power-explorer.saved-queries');
    page.postMessage('changed');
    await other;
    page.close();
  });

  it('skips a record that is not a query', async () => {
    await storage.create(query('Deals'));
    await new Promise<void>(resolve => {
      const open = indexedDB.open(SAVED_QUERY_DATABASE);
      open.onsuccess = () => {
        const transaction = open.result.transaction('saved-queries', 'readwrite');
        transaction.objectStore('saved-queries').put({ id: 'broken', name: 7 });
        transaction.oncomplete = () => {
          open.result.close();
          resolve();
        };
      };
    });

    expect(await names()).toEqual(['/Deals']);
  });
});
