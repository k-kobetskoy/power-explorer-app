import { Injectable, inject } from '@angular/core';
import { BehaviorSubject, Observable, distinctUntilChanged, map } from 'rxjs';
import { PlatformInfo } from '../../../../platform/platform-info';
import { KeyHost, SHORTCUT_TABLE, ShortcutDefinition, defaultKeys, isMacPlatform, sameKeys, shortcutById } from './shortcut-table';
import { isWellFormedKeys, refusalOf } from './shortcut-validation';

export const SHORTCUT_KEYS_STORAGE_KEY = 'power-explorer.shortcut-keys';

/** A command can have two shortcuts, as Redo has by default. */
export const MAX_KEYS_PER_COMMAND = 2;

/** The rows the user changed, by id. A row that has its default keys is not here. */
export type ShortcutChanges = Readonly<Record<string, readonly string[]>>;

export interface AssignResult {
  /** False when the row had the keys already. */
  changed: boolean;
  /** The command that gave the keys up. */
  movedFrom?: ShortcutDefinition;
  /** What the shortcuts were before: `restore` takes them back. */
  before: ShortcutChanges;
}

/**
 * The keys of the shortcuts: the defaults of SHORTCUT_TABLE, and what the user changed in Settings. It keeps only the
 * changed rows, so a new default key reaches everyone who did not change that row. Whatever is kept is checked when it
 * is read; a value that is broken or no longer allowed is dropped and the row has its default again.
 */
@Injectable({ providedIn: 'root' })
export class ShortcutKeysService {
  readonly host: KeyHost = {
    isMac: isMacPlatform(),
    inBrowser: inject(PlatformInfo, { optional: true })?.kind === 'extension'
  };

  /** The rows Settings lists, in table order. */
  readonly editableRows: readonly ShortcutDefinition[] = SHORTCUT_TABLE.filter(row => !!row.editable);

  private readonly changesSubject = new BehaviorSubject<ShortcutChanges>(this.readStored());

  readonly changes$: Observable<ShortcutChanges> = this.changesSubject.asObservable();

  get changes(): ShortcutChanges {
    return this.changesSubject.value;
  }

  /** The keys the row has now. A twin in the editor has the keys of the row it mirrors. */
  keysOf(id: string): readonly string[] {
    const owner = ownerOf(shortcutById(id));
    return this.changes[owner.id] ?? defaultKeys(owner, this.host);
  }

  keys$(id: string): Observable<readonly string[]> {
    return this.changes$.pipe(
      map(() => this.keysOf(id)),
      distinctUntilChanged((first, second) => first.length === second.length && first.every((keys, index) => keys === second[index]))
    );
  }

  defaultKeysOf(id: string): readonly string[] {
    return defaultKeys(ownerOf(shortcutById(id)), this.host);
  }

  isChanged(id: string): boolean {
    return id in this.changes;
  }

  get anyChanged(): boolean {
    return Object.keys(this.changes).length > 0;
  }

  /**
   * Puts the keys in the place of one shortcut of the command, or after its last one (`'add'`). Keys that another command
   * has move to this one, so a key is never the key of two commands.
   */
  assign(id: string, place: number | 'add', keys: string): AssignResult {
    const before = this.changes;
    const current = this.keysOf(id);
    if (current.some(own => sameKeys(own, keys))) {
      return { changed: false, before };
    }
    if (place === 'add' && current.length >= MAX_KEYS_PER_COMMAND) {
      return { changed: false, before };
    }

    const holder = this.editableRows.find(row => row.id !== id && this.keysOf(row.id).some(own => sameKeys(own, keys)));
    const next = { ...this.changes };
    if (holder) {
      this.store(next, holder.id, this.keysOf(holder.id).filter(own => !sameKeys(own, keys)));
    }
    this.store(next, id, place === 'add' ? [...current, keys] : current.map((own, index) => index === place ? keys : own));
    this.write(next);
    return { changed: true, movedFrom: holder, before };
  }

  /** Takes one shortcut away from the command. */
  remove(id: string, keys: string): ShortcutChanges {
    const before = this.changes;
    const next = { ...this.changes };
    this.store(next, id, this.keysOf(id).filter(own => !sameKeys(own, keys)));
    this.write(next);
    return before;
  }

  reset(id: string): ShortcutChanges {
    const before = this.changes;
    const next = { ...this.changes };
    delete next[ownerOf(shortcutById(id)).id];
    this.write(next);
    return before;
  }

  resetAll(): ShortcutChanges {
    const before = this.changes;
    this.write({});
    return before;
  }

  restore(changes: ShortcutChanges): void {
    this.write({ ...changes });
  }

  /** Writes the keys of a row into `changes`, or drops the row from it when the keys are its default. */
  private store(changes: Record<string, readonly string[]>, id: string, keys: readonly string[]): void {
    const owner = ownerOf(shortcutById(id));
    const defaults = defaultKeys(owner, this.host);
    const isDefault = keys.length === defaults.length && keys.every((own, index) => own === defaults[index]);
    if (isDefault) {
      delete changes[owner.id];
    } else {
      changes[owner.id] = keys;
    }
  }

  private write(changes: ShortcutChanges): void {
    try {
      if (Object.keys(changes).length) {
        localStorage.setItem(SHORTCUT_KEYS_STORAGE_KEY, JSON.stringify(changes));
      } else {
        localStorage.removeItem(SHORTCUT_KEYS_STORAGE_KEY);
      }
    } catch {
      // Storage can be unavailable; the keys then only last for this session
    }
    this.changesSubject.next(changes);
  }

  private readStored(): ShortcutChanges {
    let stored: unknown;
    try {
      stored = JSON.parse(localStorage.getItem(SHORTCUT_KEYS_STORAGE_KEY) ?? 'null');
    } catch {
      return {};
    }
    if (!stored || typeof stored !== 'object' || Array.isArray(stored)) {
      return {};
    }

    const valid: Record<string, readonly string[]> = {};
    for (const [id, keys] of Object.entries(stored)) {
      const row = this.editableRows.find(candidate => candidate.id === id);
      if (row && this.isUsable(row, keys)) {
        valid[id] = keys;
      }
    }
    return this.withoutSharedKeys(valid);
  }

  private isUsable(row: ShortcutDefinition, keys: unknown): keys is string[] {
    return Array.isArray(keys)
      && keys.length <= MAX_KEYS_PER_COMMAND
      && keys.every(one => isWellFormedKeys(one) && refusalOf(one, { ...this.host, row }) === null)
      && keys.every((one, index) => keys.findIndex(other => sameKeys(other, one)) === index);
  }

  /** A key that two commands have after a new default came in: the one the user changed gives it up, the default stays. */
  private withoutSharedKeys(changes: Record<string, readonly string[]>): Record<string, readonly string[]> {
    const result: Record<string, readonly string[]> = {};
    const keysOf = (row: ShortcutDefinition) => changes[row.id] ?? defaultKeys(row, this.host);
    for (const [id, keys] of Object.entries(changes)) {
      const taken = this.editableRows.some(row => row.id !== id && !(row.id in changes) && keysOf(row).some(own => keys.some(mine => sameKeys(own, mine))));
      if (!taken) {
        result[id] = keys;
      }
    }
    return result;
  }
}

function ownerOf(row: ShortcutDefinition): ShortcutDefinition {
  return row.mirrors ? shortcutById(row.mirrors) : row;
}
