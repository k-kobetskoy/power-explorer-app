import { TestBed } from '@angular/core/testing';
import { DEFAULT_TOP_STORAGE_KEY, DefaultTopService } from './default-top.service';

describe('DefaultTopService', () => {
  const create = () => {
    TestBed.resetTestingModule();
    return TestBed.inject(DefaultTopService);
  };

  beforeEach(() => localStorage.removeItem(DEFAULT_TOP_STORAGE_KEY));
  afterEach(() => localStorage.removeItem(DEFAULT_TOP_STORAGE_KEY));

  it('defaults to 10 when nothing is stored', () => {
    expect(create().top).toBe(10);
  });

  it('keeps a saved number across instances', () => {
    create().setTop(250);
    expect(create().top).toBe(250);
  });

  it('keeps "no top" apart from "not set"', () => {
    create().setTop(null);
    expect(create().top).toBeNull();
  });

  it('falls back to 10 on garbage in storage', () => {
    for (const garbage of ['abc', '0', '5001', '1.5', '', '-3']) {
      localStorage.setItem(DEFAULT_TOP_STORAGE_KEY, garbage);
      expect(create().top, garbage).toBe(10);
    }
  });

  it('ignores values outside the range', () => {
    const service = create();
    service.setTop(0);
    service.setTop(5001);
    service.setTop(2.5);
    expect(service.top).toBe(10);
    expect(localStorage.getItem(DEFAULT_TOP_STORAGE_KEY)).toBeNull();
  });

  it('works when storage is unavailable', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('denied');
    });
    const service = create();
    expect(service.top).toBe(10);
    service.setTop(20);
    expect(service.top).toBe(20);
  });
});
