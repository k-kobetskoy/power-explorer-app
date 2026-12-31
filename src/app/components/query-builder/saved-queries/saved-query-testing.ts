import { TestBed } from '@angular/core/testing';
import { SavedEnvironment, SavedQuery } from './saved-query';
import { SAVED_QUERY_DATABASE } from './saved-query-storage';
import { ImportedQuery } from './saved-query-transfer';

export const CONTOSO: SavedEnvironment = { url: 'https://contoso.crm.dynamics.com', name: 'Contoso Dev' };
export const FABRIKAM: SavedEnvironment = { url: 'https://fabrikam.crm.dynamics.com', name: 'Fabrikam' };

export function imported(name: string, more: Partial<ImportedQuery> = {}): ImportedQuery {
  return { name, folder: '', environment: CONTOSO, xml: '<fetch />', modifiedAt: 0, ...more };
}

export function saved(name: string, more: Partial<SavedQuery> = {}): SavedQuery {
  return { ...imported(name), id: name, revision: 1, ...more };
}

/** Every test starts with an empty storage */
export async function deleteSavedQueries(): Promise<void> {
  // Closes the connection of the storage of the test before
  TestBed.resetTestingModule();
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase(SAVED_QUERY_DATABASE);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}
