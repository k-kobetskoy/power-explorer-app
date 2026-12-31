import { Injectable } from '@angular/core';
import { BehaviorSubject, Observable } from 'rxjs';

export type CsvSeparatorName = 'comma' | 'semicolon';

export const CSV_SEPARATOR_STORAGE_KEY = 'power-explorer.csv-separator';

/** Owns what separates the values in an exported CSV file */
@Injectable({ providedIn: 'root' })
export class CsvSeparatorService {
  private readonly separatorSubject = new BehaviorSubject<CsvSeparatorName>(this.readStoredSeparator());

  readonly separator$: Observable<CsvSeparatorName> = this.separatorSubject.asObservable();

  get separator(): CsvSeparatorName {
    return this.separatorSubject.value;
  }

  setSeparator(separator: CsvSeparatorName): void {
    try {
      localStorage.setItem(CSV_SEPARATOR_STORAGE_KEY, separator);
    } catch {
      // Storage can be unavailable; the choice then only lasts for this session
    }
    this.separatorSubject.next(separator);
  }

  private readStoredSeparator(): CsvSeparatorName {
    try {
      const stored = localStorage.getItem(CSV_SEPARATOR_STORAGE_KEY);
      return stored === 'comma' || stored === 'semicolon' ? stored : 'comma';
    } catch {
      return 'comma';
    }
  }
}
