import { Injectable } from '@angular/core';
import { METADATA_DEFAULT_WIDTH, METADATA_MIN_WIDTH } from './metadata-panel-width';

export const METADATA_OPEN_STORAGE_KEY = 'power-explorer.metadata-panel-open';
export const METADATA_WIDTH_STORAGE_KEY = 'power-explorer.metadata-panel-width';

/** The last choice about the metadata panel: a new tab and the next start take it, an open tab keeps its own. */
@Injectable({ providedIn: 'root' })
export class MetadataPanelSettings {
  get open(): boolean {
    return read(METADATA_OPEN_STORAGE_KEY) === 'true';
  }

  set open(open: boolean) {
    write(METADATA_OPEN_STORAGE_KEY, String(open));
  }

  get width(): number {
    const width = Number(read(METADATA_WIDTH_STORAGE_KEY));
    return width >= METADATA_MIN_WIDTH ? width : METADATA_DEFAULT_WIDTH;
  }

  set width(width: number) {
    write(METADATA_WIDTH_STORAGE_KEY, String(width));
  }
}

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Storage can be unavailable; the choice then only lasts while the tab is open
  }
}
