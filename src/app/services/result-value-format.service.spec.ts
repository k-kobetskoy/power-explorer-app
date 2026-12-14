import { TestBed } from '@angular/core/testing';
import { RESULT_VALUE_FORMAT_STORAGE_KEY, ResultValueFormatService } from './result-value-format.service';

describe('ResultValueFormatService', () => {
  const create = () => {
    TestBed.resetTestingModule();
    return TestBed.inject(ResultValueFormatService);
  };

  beforeEach(() => localStorage.removeItem(RESULT_VALUE_FORMAT_STORAGE_KEY));
  afterEach(() => localStorage.removeItem(RESULT_VALUE_FORMAT_STORAGE_KEY));

  it('defaults to formatted', () => {
    expect(create().format).toBe('formatted');
  });

  it('keeps the choice across instances', () => {
    create().setFormat('raw');
    expect(create().format).toBe('raw');
  });

  it('falls back to formatted on garbage in storage', () => {
    localStorage.setItem(RESULT_VALUE_FORMAT_STORAGE_KEY, 'both');
    expect(create().format).toBe('formatted');
  });

  it('works when storage is unavailable', () => {
    spyOn(Storage.prototype, 'getItem').and.throwError('denied');
    spyOn(Storage.prototype, 'setItem').and.throwError('denied');
    const service = create();
    expect(service.format).toBe('formatted');
    service.setFormat('raw');
    expect(service.format).toBe('raw');
  });
});
