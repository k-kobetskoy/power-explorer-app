import { TestBed } from '@angular/core/testing';
import { RESULT_HEADER_TYPE_STORAGE_KEY, ResultHeaderTypeService } from './result-header-type.service';

describe('ResultHeaderTypeService', () => {
  const create = () => {
    TestBed.resetTestingModule();
    return TestBed.inject(ResultHeaderTypeService);
  };

  beforeEach(() => localStorage.removeItem(RESULT_HEADER_TYPE_STORAGE_KEY));
  afterEach(() => localStorage.removeItem(RESULT_HEADER_TYPE_STORAGE_KEY));

  it('shows the icon by default', () => {
    expect(create().type).toBe('icon');
  });

  it('keeps the choice and publishes it', () => {
    const service = create();
    const seen: string[] = [];
    service.type$.subscribe(type => seen.push(type));

    service.setType('caption');

    expect(seen).toEqual(['icon', 'caption']);
    expect(localStorage.getItem(RESULT_HEADER_TYPE_STORAGE_KEY)).toBe('caption');
    expect(create().type).toBe('caption');
  });

  it('falls back to the icon for a value it does not know', () => {
    localStorage.setItem(RESULT_HEADER_TYPE_STORAGE_KEY, 'banner');

    expect(create().type).toBe('icon');
  });

  it('falls back to the icon when the storage cannot be read, and still takes a choice', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('denied');
    });
    const service = create();

    expect(service.type).toBe('icon');
    service.setType('caption');
    expect(service.type).toBe('caption');
  });
});
