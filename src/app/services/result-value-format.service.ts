import { Injectable } from '@angular/core';
import { BehaviorSubject, Observable } from 'rxjs';

/** 'formatted': the display text of Dataverse; 'raw': the stored value */
export type ResultValueFormat = 'formatted' | 'raw';

export const RESULT_VALUE_FORMAT_STORAGE_KEY = 'power-explorer.result-value-format';

/** Owns which values the result table shows by default. The toggle in the result header only changes the current session. */
@Injectable({ providedIn: 'root' })
export class ResultValueFormatService {
  private readonly formatSubject = new BehaviorSubject<ResultValueFormat>(this.readStoredFormat());

  readonly format$: Observable<ResultValueFormat> = this.formatSubject.asObservable();

  get format(): ResultValueFormat {
    return this.formatSubject.value;
  }

  setFormat(format: ResultValueFormat): void {
    try {
      localStorage.setItem(RESULT_VALUE_FORMAT_STORAGE_KEY, format);
    } catch {
      // Storage can be unavailable; the choice then only lasts for this session
    }
    this.formatSubject.next(format);
  }

  private readStoredFormat(): ResultValueFormat {
    try {
      const stored = localStorage.getItem(RESULT_VALUE_FORMAT_STORAGE_KEY);
      return stored === 'formatted' || stored === 'raw' ? stored : 'formatted';
    } catch {
      return 'formatted';
    }
  }
}
