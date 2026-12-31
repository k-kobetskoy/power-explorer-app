import { Injectable } from '@angular/core';
import { DateZone } from '../code-formats/code-format';
import { CodeFormatId, codeFormatOf } from '../code-formats/code-formats';

export const CODE_FORMAT_STORAGE_KEY = 'power-explorer.code-format';
export const CODE_PANEL_OPEN_STORAGE_KEY = 'power-explorer.code-panel-open';
export const CODE_PANEL_SHARE_STORAGE_KEY = 'power-explorer.code-panel-share';
export const CODE_DATE_ZONE_STORAGE_KEY = 'power-explorer.code-date-zone';

const DEFAULT_SHARE = 0.5;

/** The last choice about the code panel: a new tab and the next start take it, an open tab keeps its own. */
@Injectable({ providedIn: 'root' })
export class CodePanelSettings {
  get format(): CodeFormatId {
    return codeFormatOf(read(CODE_FORMAT_STORAGE_KEY)).id;
  }

  set format(id: CodeFormatId) {
    write(CODE_FORMAT_STORAGE_KEY, id);
  }

  get dateZone(): DateZone {
    return read(CODE_DATE_ZONE_STORAGE_KEY) === 'user' ? 'user' : 'utc';
  }

  set dateZone(zone: DateZone) {
    write(CODE_DATE_ZONE_STORAGE_KEY, zone);
  }

  get open(): boolean {
    return read(CODE_PANEL_OPEN_STORAGE_KEY) === 'true';
  }

  set open(open: boolean) {
    write(CODE_PANEL_OPEN_STORAGE_KEY, String(open));
  }

  /** The part of the width that the code takes next to the XML. */
  get share(): number {
    const share = Number(read(CODE_PANEL_SHARE_STORAGE_KEY));
    return share > 0 && share < 1 ? share : DEFAULT_SHARE;
  }

  set share(share: number) {
    write(CODE_PANEL_SHARE_STORAGE_KEY, String(share));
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
