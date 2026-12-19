import { Injectable } from '@angular/core';
import { BehaviorSubject, Observable } from 'rxjs';

export const SKIP_VALIDATION_EXECUTE_SOURCE_STORAGE_KEY = 'power-explorer.skip-validation-execute-source';

/** tree: Execute runs the FetchXML rendered from the query tree; editor: it runs the editor text as it is */
export type SkipValidationExecuteSource = 'tree' | 'editor';

export const DEFAULT_SKIP_VALIDATION_EXECUTE_SOURCE: SkipValidationExecuteSource = 'tree';

function isSource(value: unknown): value is SkipValidationExecuteSource {
  return value === 'tree' || value === 'editor';
}

/** Owns what Execute runs while "Skip validation" is on. Without that switch Execute always runs the tree. */
@Injectable({ providedIn: 'root' })
export class SkipValidationExecuteSourceService {
  private readonly sourceSubject = new BehaviorSubject<SkipValidationExecuteSource>(this.readStoredSource());

  readonly source$: Observable<SkipValidationExecuteSource> = this.sourceSubject.asObservable();

  get source(): SkipValidationExecuteSource {
    return this.sourceSubject.value;
  }

  setSource(source: SkipValidationExecuteSource): void {
    if (!isSource(source)) return;
    try {
      localStorage.setItem(SKIP_VALIDATION_EXECUTE_SOURCE_STORAGE_KEY, source);
    } catch {
      // Storage can be unavailable; the choice then only lasts for this session
    }
    this.sourceSubject.next(source);
  }

  private readStoredSource(): SkipValidationExecuteSource {
    try {
      const stored = localStorage.getItem(SKIP_VALIDATION_EXECUTE_SOURCE_STORAGE_KEY);
      return isSource(stored) ? stored : DEFAULT_SKIP_VALIDATION_EXECUTE_SOURCE;
    } catch {
      return DEFAULT_SKIP_VALIDATION_EXECUTE_SOURCE;
    }
  }
}
