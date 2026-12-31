import { TestBed } from '@angular/core/testing';
import { CSV_SEPARATOR_STORAGE_KEY, CsvSeparatorService } from './csv-separator.service';

describe('CsvSeparatorService', () => {
  const create = () => {
    TestBed.resetTestingModule();
    return TestBed.inject(CsvSeparatorService);
  };

  beforeEach(() => localStorage.removeItem(CSV_SEPARATOR_STORAGE_KEY));
  afterEach(() => localStorage.removeItem(CSV_SEPARATOR_STORAGE_KEY));

  it('defaults to a comma', () => {
    expect(create().separator).toBe('comma');
  });

  it('keeps the choice across instances', () => {
    create().setSeparator('semicolon');
    expect(create().separator).toBe('semicolon');
  });

  it('falls back to a comma on garbage in storage', () => {
    localStorage.setItem(CSV_SEPARATOR_STORAGE_KEY, 'tab');
    expect(create().separator).toBe('comma');
  });

  it('works when storage is unavailable', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('denied');
    });
    const service = create();
    expect(service.separator).toBe('comma');
    service.setSeparator('semicolon');
    expect(service.separator).toBe('semicolon');
  });
});
