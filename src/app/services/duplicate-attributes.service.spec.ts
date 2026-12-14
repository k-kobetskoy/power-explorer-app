import { TestBed } from '@angular/core/testing';
import { DUPLICATE_ATTRIBUTES_STORAGE_KEY, DuplicateAttributesService } from './duplicate-attributes.service';

describe('DuplicateAttributesService', () => {
  const create = () => {
    TestBed.resetTestingModule();
    return TestBed.inject(DuplicateAttributesService);
  };

  beforeEach(() => localStorage.removeItem(DUPLICATE_ATTRIBUTES_STORAGE_KEY));
  afterEach(() => localStorage.removeItem(DUPLICATE_ATTRIBUTES_STORAGE_KEY));

  it('defaults to mark when nothing is stored', () => {
    expect(create().mode).toBe('mark');
  });

  it('keeps a saved mode across instances', () => {
    create().setMode('hide');
    expect(create().mode).toBe('hide');
  });

  it('falls back to mark on garbage in storage', () => {
    for (const garbage of ['abc', '', 'HIDE', 'null']) {
      localStorage.setItem(DUPLICATE_ATTRIBUTES_STORAGE_KEY, garbage);
      expect(create().mode).withContext(garbage).toBe('mark');
    }
  });

  it('ignores a mode it does not know', () => {
    const service = create();
    service.setMode('remove' as never);
    expect(service.mode).toBe('mark');
  });
});
