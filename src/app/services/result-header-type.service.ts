import { Injectable } from '@angular/core';
import { BehaviorSubject, Observable } from 'rxjs';

/** 'icon': an icon of the type in the column header; 'caption': the type under the name */
export type ResultHeaderType = 'icon' | 'caption';

export const RESULT_HEADER_TYPE_STORAGE_KEY = 'power-explorer.result-header-type';

/** Owns how the header of the result table shows the type of a column. There is no UI to change it yet. */
@Injectable({ providedIn: 'root' })
export class ResultHeaderTypeService {
  private readonly typeSubject = new BehaviorSubject<ResultHeaderType>(this.readStoredType());

  readonly type$: Observable<ResultHeaderType> = this.typeSubject.asObservable();

  get type(): ResultHeaderType {
    return this.typeSubject.value;
  }

  setType(type: ResultHeaderType): void {
    try {
      localStorage.setItem(RESULT_HEADER_TYPE_STORAGE_KEY, type);
    } catch {
      // Storage can be unavailable; the choice then only lasts for this session
    }
    this.typeSubject.next(type);
  }

  private readStoredType(): ResultHeaderType {
    try {
      const stored = localStorage.getItem(RESULT_HEADER_TYPE_STORAGE_KEY);
      return stored === 'icon' || stored === 'caption' ? stored : 'icon';
    } catch {
      return 'icon';
    }
  }
}
