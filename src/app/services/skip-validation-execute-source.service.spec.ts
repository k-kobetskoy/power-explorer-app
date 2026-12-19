import { TestBed } from '@angular/core/testing';
import { SKIP_VALIDATION_EXECUTE_SOURCE_STORAGE_KEY, SkipValidationExecuteSourceService } from './skip-validation-execute-source.service';

describe('SkipValidationExecuteSourceService', () => {
  const create = () => {
    TestBed.resetTestingModule();
    return TestBed.inject(SkipValidationExecuteSourceService);
  };

  beforeEach(() => localStorage.removeItem(SKIP_VALIDATION_EXECUTE_SOURCE_STORAGE_KEY));
  afterEach(() => localStorage.removeItem(SKIP_VALIDATION_EXECUTE_SOURCE_STORAGE_KEY));

  it('defaults to the tree when nothing is stored', () => {
    expect(create().source).toBe('tree');
  });

  it('keeps a saved source across instances', () => {
    create().setSource('editor');
    expect(create().source).toBe('editor');
  });

  it('publishes a change on source$', () => {
    const service = create();
    const seen: string[] = [];
    service.source$.subscribe(source => seen.push(source));

    service.setSource('editor');

    expect(seen).toEqual(['tree', 'editor']);
  });

  it('falls back to the tree on garbage in storage', () => {
    for (const garbage of ['abc', '', 'EDITOR', 'null']) {
      localStorage.setItem(SKIP_VALIDATION_EXECUTE_SOURCE_STORAGE_KEY, garbage);
      expect(create().source).withContext(garbage).toBe('tree');
    }
  });

  it('ignores a source it does not know', () => {
    const service = create();
    service.setSource('text' as never);
    expect(service.source).toBe('tree');
    expect(localStorage.getItem(SKIP_VALIDATION_EXECUTE_SOURCE_STORAGE_KEY)).toBeNull();
  });
});
