import { TestBed } from '@angular/core/testing';
import { SHORTCUT_HINTS_STORAGE_KEY, ShortcutHintsService } from './shortcut-hints.service';

describe('ShortcutHintsService', () => {
  afterEach(() => localStorage.removeItem(SHORTCUT_HINTS_STORAGE_KEY));

  it('is on by default', () => {
    localStorage.removeItem(SHORTCUT_HINTS_STORAGE_KEY);

    expect(TestBed.inject(ShortcutHintsService).enabled).toBeTrue();
  });

  it('remembers the choice', () => {
    TestBed.inject(ShortcutHintsService).setEnabled(false);

    expect(localStorage.getItem(SHORTCUT_HINTS_STORAGE_KEY)).toBe('false');
    TestBed.resetTestingModule();
    expect(TestBed.inject(ShortcutHintsService).enabled).toBeFalse();
  });
});
