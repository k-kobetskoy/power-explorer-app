import { Injectable } from '@angular/core';
import { IDataStorageService } from './abstract/i-data-storage-service';
import { BehaviorSubject } from 'rxjs';

@Injectable({ providedIn: 'root', })
export class CacheStorageService implements IDataStorageService {

  private items = new Map<string, BehaviorSubject<any>>();

  getItem<T>(key: string): BehaviorSubject<T> {
    let item$: BehaviorSubject<T> = this.items.get(key);
    if (!item$) {
      item$ = new BehaviorSubject<T>(null);
      this.items.set(key, item$);
    }
    return item$;
  }

  setItem<T>(item: T, key: string): void {
    this.getItem<T>(key).next(item);
  }

  /**
   * Forgets everything cached. Subjects handed out earlier keep their value and get nothing new
   * (subscribers do not expect null), so a stream has to ask again to see fresh data: the metadata
   * streams do that when the environment is published.
   */
  clear(): void {
    this.items.clear();
  }
}
