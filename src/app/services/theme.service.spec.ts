import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { THEME_STORAGE_KEY, ThemeService } from './theme.service';

describe('ThemeService', () => {
  beforeEach(() => {
    localStorage.removeItem(THEME_STORAGE_KEY);
    document.documentElement.classList.remove('dark');
  });

  afterEach(() => {
    localStorage.removeItem(THEME_STORAGE_KEY);
    document.documentElement.classList.remove('dark');
    document.documentElement.style.colorScheme = '';
  });

  it('defaults to following the system', () => {
    const service = TestBed.inject(ThemeService);
    expect(service.preference).toBe('system');
  });

  it('puts the dark class and color-scheme on <html> for the dark preference', async () => {
    const service = TestBed.inject(ThemeService);
    service.setPreference('dark');
    expect(await firstValueFrom(service.resolvedTheme$)).toBe('dark');
    expect(document.documentElement.classList.contains('dark')).toBeTrue();
    expect(document.documentElement.style.colorScheme).toBe('dark');
  });

  it('removes the dark class for the light preference', async () => {
    const service = TestBed.inject(ThemeService);
    service.setPreference('dark');
    service.setPreference('light');
    expect(await firstValueFrom(service.resolvedTheme$)).toBe('light');
    expect(document.documentElement.classList.contains('dark')).toBeFalse();
    expect(document.documentElement.style.colorScheme).toBe('light');
  });

  it('stores the choice and reads it back', () => {
    TestBed.inject(ThemeService).setPreference('light');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
    TestBed.resetTestingModule();
    expect(TestBed.inject(ThemeService).preference).toBe('light');
  });
});
