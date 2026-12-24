import { ChangeDetectionStrategy, Component, ElementRef, Injector, afterNextRender, inject } from '@angular/core';
import { AsyncPipe } from '@angular/common';
import { LiveAnnouncer } from '@angular/cdk/a11y';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucidePlus, lucideRotateCcw, lucideX } from '@ng-icons/lucide';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { HlmSwitchImports } from '@spartan-ng/helm/switch';
import { HlmTooltip } from '@spartan-ng/helm/tooltip';
import { Observable, map } from 'rxjs';
import { ShortcutHintsService } from 'src/app/services/shortcut-hints.service';
import { MAX_KEYS_PER_COMMAND, ShortcutChanges, ShortcutKeysService } from '../../../query-builder/services/shortcuts/shortcut-keys.service';
import { SHORTCUT_TABLE, ShortcutDefinition, isMacPlatform, isReservedKey, keysLabel } from '../../../query-builder/services/shortcuts/shortcut-table';
import { judgeKeyPress, typedModifiers } from '../../../query-builder/services/shortcuts/shortcut-validation';

interface RowView {
  row: ShortcutDefinition;
  /** The keys as they are written for people: `Ctrl+Shift+Z`. */
  labels: string[];
  changed: boolean;
  /** What Reset gives back: `Ctrl+Y and Ctrl+Shift+Z`, or `none`. */
  defaultText: string;
}

interface GroupView {
  name: string;
  rows: RowView[];
}

interface Recording {
  rowId: string;
  /** The place of the shortcut that is replaced, or `add` for a new one. */
  place: number | 'add';
  /** The modifiers that are down while the keys are not complete. */
  typed: string;
}

/** What the user can take back: the move of a key, or Reset all. `rowId` is null for the notice under the header. */
interface Notice {
  rowId: string | null;
  text: string;
  before: ShortcutChanges;
}

/** The Keyboard section of Settings: the keys of the builder commands, and how to change them. */
@Component({
  imports: [AsyncPipe, NgIcon, HlmButtonImports, HlmSwitchImports, HlmTooltip],
  providers: [provideIcons({ lucidePlus, lucideRotateCcw, lucideX })],
  selector: 'app-keyboard-settings',
  templateUrl: './keyboard-settings.component.html',
  host: { class: 'block' },
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class KeyboardSettingsComponent {
  private readonly keys = inject(ShortcutKeysService);
  private readonly hintsService = inject(ShortcutHintsService);
  private readonly announcer = inject(LiveAnnouncer);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  private readonly isMac = isMacPlatform();

  readonly shortcutHints$ = this.hintsService.enabled$;
  readonly groups$: Observable<GroupView[]> = this.keys.changes$.pipe(map(() => this.groups()));
  readonly anyChanged$: Observable<boolean> = this.keys.changes$.pipe(map(() => this.keys.anyChanged));
  readonly maxKeys = MAX_KEYS_PER_COMMAND;

  /** The keys of the tree that Settings cannot change, so that all of them can be read in one place. */
  readonly fixedKeys = SHORTCUT_TABLE.filter(row => !row.editable && !row.mirrors && row.pane !== 'any')
    .map(row => ({ label: row.label, keys: row.keys.map(keys => this.label(keys)).join(', ') }));
  readonly tabNumberKeys = `${this.label(this.keys.defaultKeysOf('tab-1')[0])} to 8, ${this.label(this.keys.defaultKeysOf('tab-last')[0])}`;

  recording: Recording | null = null;
  /** Why the last key was not taken, under the row that is recorded. */
  error: { rowId: string; text: string } | null = null;
  notice: Notice | null = null;

  onShortcutHintsChange(enabled: boolean) {
    this.hintsService.setEnabled(enabled);
  }

  isRecording(rowId: string, place: number | 'add'): boolean {
    return this.recording?.rowId === rowId && this.recording.place === place;
  }

  keyLabel(view: RowView, place: number | 'add'): string {
    if (this.isRecording(view.row.id, place)) {
      return this.recording!.typed || 'Press keys…';
    }
    return place === 'add' ? '' : view.labels[place];
  }

  /** A key in the shape of a key. While it records, it is a field that waits for the keys: wider, with the ring of a focused field. */
  keyClass(view: RowView, place: number | 'add'): string {
    const base = 'h-6 rounded-[5px] border px-1.5 text-xs outline-none';
    if (!this.isRecording(view.row.id, place)) {
      return `${base} border-border bg-[var(--field)] text-foreground hover:bg-[var(--field-hover)] focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50`;
    }
    const typedKeys = !!this.recording!.typed;
    return `${base} border-ring bg-background ring-[3px] ring-ring/50 min-w-28 text-left ${typedKeys ? 'text-foreground' : 'text-muted-foreground'}`;
  }

  /** Visible when the row is hovered or has the focus, unless the command has no key: then it is the way in. */
  plusClass(view: RowView): string {
    const base = 'text-muted-foreground hover:text-foreground';
    return view.labels.length ? `${base} opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100` : base;
  }

  keyAriaLabel(view: RowView, index: number): string {
    return this.isRecording(view.row.id, index)
      ? this.recordingAriaLabel(view.row)
      : `${view.labels[index]}, shortcut for ${view.row.label}. Enter to change, Delete to remove.`;
  }

  recordingAriaLabel(row: ShortcutDefinition): string {
    return `Recording a shortcut for ${row.label}. Press the keys, or Esc to cancel.`;
  }

  startRecording(row: ShortcutDefinition, place: number | 'add') {
    // A click on the field that is recording only keeps it
    if (this.isRecording(row.id, place)) return;
    this.recording = { rowId: row.id, place, typed: '' };
    this.error = null;
    this.focus(row.id, place);
  }

  /** The key press inside a recording field: every key is read, none reaches a shortcut of the builder or the window. */
  onKeydown(event: KeyboardEvent, row: ShortcutDefinition, place: number | 'add') {
    if (!this.isRecording(row.id, place)) {
      if ((event.key === 'Delete' || event.key === 'Backspace') && place !== 'add' && !event.ctrlKey && !event.metaKey && !event.altKey) {
        event.preventDefault();
        this.removeAt(row, place);
      }
      return;
    }

    // Tab leaves as it always does, and the field is not recording any more
    if (event.key === 'Tab') {
      this.stopRecording();
      return;
    }
    // The window has to do its job with its own keys (reload, zoom, developer tools); the field only says no
    if (!isReservedKey(event)) {
      event.preventDefault();
      event.stopPropagation();
    }
    this.error = null;

    if (event.key === 'Escape' && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey) {
      this.stopRecording();
      this.announcer.announce('Cancelled');
      this.focus(row.id, place === 'add' ? 'plus' : place);
      return;
    }

    const judgement = judgeKeyPress(event, { ...this.keys.host, row });
    switch (judgement.status) {
      case 'waiting':
        this.recording!.typed = judgement.typed;
        break;
      case 'refused':
        this.error = { rowId: row.id, text: judgement.message };
        this.recording!.typed = typedModifiers(event, this.isMac);
        this.announcer.announce(judgement.message);
        break;
      case 'accepted':
        this.accept(row, place, judgement.keys);
        break;
    }
  }

  /** A key that is let go of must not click the button that is recording. */
  onKeyup(event: KeyboardEvent, row: ShortcutDefinition, place: number | 'add') {
    if (this.isRecording(row.id, place)) {
      event.preventDefault();
      this.recording!.typed = typedModifiers(event, this.isMac);
    }
  }

  /** Clicking or tabbing away ends the recording. The X of the field keeps the focus where it is, so a click on it is not a leave. */
  onFocusOut(event: FocusEvent, row: ShortcutDefinition, place: number | 'add') {
    const next = event.relatedTarget as Node | null;
    if (this.isRecording(row.id, place) && !(next && (event.currentTarget as HTMLElement).closest('[data-recorder]')?.contains(next))) {
      this.stopRecording();
    }
  }

  removeAt(row: ShortcutDefinition, place: number) {
    const keys = this.keys.keysOf(row.id)[place];
    if (!keys) return;
    this.keys.remove(row.id, keys);
    this.stopRecording();
    this.notice = null;
    this.announcer.announce(`${this.label(keys)} removed from ${row.label}`);
    this.focus(row.id, this.keys.keysOf(row.id).length ? 0 : 'plus');
  }

  reset(view: RowView) {
    this.keys.reset(view.row.id);
    this.stopRecording();
    this.notice = null;
    this.announcer.announce(`${view.row.label} is back to ${view.defaultText}`);
  }

  resetAll() {
    const before = this.keys.resetAll();
    this.stopRecording();
    this.notice = { rowId: null, text: 'All shortcuts are back to default.', before };
    this.announcer.announce(this.notice.text);
  }

  undoNotice() {
    if (!this.notice) return;
    this.keys.restore(this.notice.before);
    this.notice = null;
    this.announcer.announce('Undone');
  }

  noticeOf(row: ShortcutDefinition): Notice | null {
    return this.notice?.rowId === row.id ? this.notice : null;
  }

  errorOf(row: ShortcutDefinition): string | null {
    return this.error?.rowId === row.id ? this.error.text : null;
  }

  private accept(row: ShortcutDefinition, place: number | 'add', keys: string) {
    const result = this.keys.assign(row.id, place, keys);
    this.stopRecording();
    const label = this.label(keys);
    if (result.movedFrom) {
      this.notice = { rowId: row.id, text: `${label} moved here from ${result.movedFrom.label}.`, before: result.before };
      this.announcer.announce(`${label} moved from ${result.movedFrom.label} to ${row.label}`);
    } else {
      this.notice = null;
      this.announcer.announce(`${row.label}: ${label}`);
    }
    const kept = this.keys.keysOf(row.id);
    this.focus(row.id, place === 'add' ? kept.length - 1 : place);
  }

  private stopRecording() {
    this.recording = null;
    this.error = null;
  }

  private label(keys: string): string {
    return keysLabel(keys, this.isMac);
  }

  private groups(): GroupView[] {
    const groups: GroupView[] = [];
    for (const row of this.keys.editableRows) {
      const name = row.editable!.group;
      let group = groups.find(candidate => candidate.name === name);
      if (!group) {
        group = { name, rows: [] };
        groups.push(group);
      }
      const defaults = this.keys.defaultKeysOf(row.id).map(keys => this.label(keys));
      group.rows.push({
        row,
        labels: this.keys.keysOf(row.id).map(keys => this.label(keys)),
        changed: this.keys.isChanged(row.id),
        defaultText: defaults.length ? defaults.join(' and ') : 'none'
      });
    }
    return groups;
  }

  /** The element is drawn after the state changes: the focus goes there once it is. */
  private focus(rowId: string, place: number | 'add' | 'plus') {
    afterNextRender(() => {
      this.host.nativeElement.querySelector<HTMLElement>(`[data-key="${rowId}:${place}"]`)?.focus();
    }, { injector: this.injector });
  }
}
