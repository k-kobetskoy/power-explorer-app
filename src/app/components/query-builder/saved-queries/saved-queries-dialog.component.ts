import { AsyncPipe } from '@angular/common';
import {
  ChangeDetectionStrategy, Component, ElementRef, Injector, ViewChild, afterNextRender, inject
} from '@angular/core';
import { CdkContextMenuTrigger } from '@angular/cdk/menu';
import { NgIcon, provideIcons } from '@ng-icons/core';
import {
  lucideDatabase, lucideEllipsis, lucideFileDown, lucideFolderPen, lucidePencil, lucideSearch, lucideTrash2
} from '@ng-icons/lucide';
import { BrnCommand, BrnCommandImports } from '@spartan-ng/brain/command';
import { BrnDialogRef, injectBrnDialogContext } from '@spartan-ng/brain/dialog';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { HlmDialogImports, HlmDialogService } from '@spartan-ng/helm/dialog';
import { HlmDropdownMenuImports } from '@spartan-ng/helm/dropdown-menu';
import { HlmInputGroupImports } from '@spartan-ng/helm/input-group';
import { HlmToggleGroupImports } from '@spartan-ng/helm/toggle-group';
import { BehaviorSubject, Observable, Subject, combineLatest, firstValueFrom, map, startWith, switchMap, tap } from 'rxjs';
import { ConnectionStore } from 'src/app/platform/connection-store';
import { PlatformInfo } from 'src/app/platform/platform-info';
import { FileService, UnreadableFileError, safeFileName } from 'src/app/services/file.service';
import { ShortcutKeysService } from '../services/shortcuts/shortcut-keys.service';
import { keysLabel } from '../services/shortcuts/shortcut-table';
import { DeleteFolderDialogComponent, RenameFolderDialogComponent } from './folder-dialogs.component';
import { ImportConflictsContext, ImportConflictsDialogComponent } from './import-conflicts-dialog.component';
import { SaveQueryContext, SaveQueryDialogComponent } from './save-query-dialog.component';
import { SavedEnvironment, SavedQuery, environmentKey, freeName, sameEnvironment, savedEnvironment } from './saved-query';
import { ListModel, dateLabel, folderScope, listModel } from './saved-query-list';
import { SavedQueryStorage, StorageFullError } from './saved-query-storage';
import { ConflictChoice, exportFileName, exportText, planImport, readExportText } from './saved-query-transfer';

export interface SavedQueriesContext {
  /** Whether a query opens in a new tab: the one of this tab is not to be replaced */
  inNewTab: boolean;
  linkedId: string | null;
  /** The environment of the tab */
  environment: SavedEnvironment | null;
}

/** What the footer says instead of its usual text */
type Message =
  | { kind: 'deleted', name: string, queries: SavedQuery[] }
  | { kind: 'moved', name: string, to: string }
  | { kind: 'text', text: string };

interface DialogModel {
  /** Null while the queries are read for the first time, or cannot be read */
  list: ListModel | null;
  unreadable: boolean;
  total: number;
  search: string;
}

/** Closes with the query to open */
@Component({
  selector: 'app-saved-queries-dialog',
  imports: [
    AsyncPipe,
    NgIcon,
    CdkContextMenuTrigger,
    BrnCommandImports,
    HlmButtonImports,
    HlmDialogImports,
    HlmDropdownMenuImports,
    HlmInputGroupImports,
    HlmToggleGroupImports
  ],
  providers: [provideIcons({
    lucideDatabase, lucideEllipsis, lucideFileDown, lucideFolderPen, lucidePencil, lucideSearch, lucideTrash2
  })],
  templateUrl: './saved-queries-dialog.component.html',
  styleUrls: ['./saved-queries-dialog.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class SavedQueriesDialogComponent {
  private readonly dialogRef = inject<BrnDialogRef<SavedQuery>>(BrnDialogRef);
  private readonly context = injectBrnDialogContext<SavedQueriesContext>();
  private readonly dialog = inject(HlmDialogService);
  private readonly storage = inject(SavedQueryStorage);
  private readonly files = inject(FileService);
  private readonly connections = inject(ConnectionStore);
  private readonly injector = inject(Injector);
  private readonly shortcuts = inject(ShortcutKeysService);
  private readonly host: HTMLElement = inject(ElementRef).nativeElement;

  @ViewChild(BrnCommand) private readonly command?: BrnCommand;

  readonly environment = this.context.environment;
  readonly linkedId = this.context.linkedId;
  readonly opensText = `Opens in ${this.context.inNewTab ? 'a new' : 'this'} tab`
    + (this.environment ? `, in ${this.environment.name}.` : '.');
  readonly storedText = inject(PlatformInfo).kind === 'extension'
    ? 'Saved only in this browser. Removing the extension deletes them.'
    : 'Saved only on this device.';
  /** Null when the user took every key away from Save */
  readonly saveKeys$ = this.shortcuts.keys$('save').pipe(map(([keys]) => keys ? keysLabel(keys, this.shortcuts.host.isMac) : null));
  /** The rows are filtered here: the command only moves through them */
  readonly keepAll = () => true;
  readonly date = (query: SavedQuery) => dateLabel(query.modifiedAt);

  /** The choice is not remembered: the list starts with the environment of the tab */
  readonly all$ = new BehaviorSubject(false);
  private readonly search$ = new BehaviorSubject('');
  private readonly retry$ = new Subject<void>();
  readonly message$ = new BehaviorSubject<Message | null>(null);
  /** The rows the last import added */
  readonly imported$ = new BehaviorSubject<ReadonlySet<string>>(new Set());
  readonly model$: Observable<DialogModel>;

  private queries: SavedQuery[] = [];
  private lastSearch = '';
  /** A dialog on top of this one is open: the focus is its own */
  private childOpen = false;
  private reveal: string | null = null;

  constructor() {
    const queries$ = this.retry$.pipe(startWith(undefined), switchMap(() => this.storage.watch()), tap(queries => {
      this.queries = queries ?? [];
    }));

    this.model$ = combineLatest([queries$, this.all$, this.search$]).pipe(
      map(([queries, all, search]): DialogModel => ({
        list: queries && listModel(queries, { current: this.environment, all, search }),
        unreadable: !queries,
        total: queries?.length ?? 0,
        search: search.trim()
      })),
      tap(model => this.keepActiveRow(model.search)));

    afterNextRender(() => this.focusSearch());
  }

  setSearch(search: string): void {
    this.search$.next(search);
  }

  retry(): void {
    this.retry$.next();
    this.focusSearch();
  }

  showAll(): void {
    this.all$.next(true);
    this.message$.next(null);
    this.focusSearch();
  }

  clearSearch(): void {
    this.command?.search.set('');
    this.search$.next('');
    this.focusSearch();
  }

  open(query: SavedQuery): void {
    this.dialogRef.close(query);
  }

  onSearchKey(event: KeyboardEvent): void {
    if (event.key !== 'ContextMenu' && !(event.key === 'F10' && event.shiftKey)) return;
    event.preventDefault();
    const row = this.host.querySelector('[brnCommandItem][data-selected]')?.closest<HTMLElement>('.query-row');
    if (row) this.openMenu(row, row.getBoundingClientRect().left + 32);
  }

  /** Opens the menu that the right click opens, below the row */
  openMenu(row: HTMLElement, left: number): void {
    row.dispatchEvent(new MouseEvent('contextmenu',
      { bubbles: true, cancelable: true, clientX: left, clientY: row.getBoundingClientRect().bottom }));
  }

  onMenuClosed(): void {
    if (!this.childOpen) this.focusSearch();
  }

  async rename(query: SavedQuery): Promise<void> {
    const environments = await this.knownEnvironments();
    const moved = await this.child<SavedQuery, SaveQueryContext>(SaveQueryDialogComponent, {
      title: 'Rename or move',
      environment: query.environment,
      folder: query.folder,
      name: query.name,
      xml: query.xml,
      moving: query,
      environments
    }, 'block overflow-hidden p-0 sm:max-w-[420px] motion-reduce:animate-none');

    const hidden = !!moved?.environment && !!this.environment && !this.all$.value
      && !sameEnvironment(moved.environment, this.environment);
    if (hidden) {
      this.message$.next({ kind: 'moved', name: moved!.name, to: moved!.environment!.name });
    }
  }

  saveToFile(query: SavedQuery): void {
    this.files.save(`${safeFileName(query.name, 'query')}.xml`, query.xml, 'application/xml');
  }

  async remove(query: SavedQuery): Promise<void> {
    this.focusSearch();
    try {
      const queries = await this.storage.remove([query.id]);
      this.message$.next({ kind: 'deleted', name: query.name, queries });
    } catch {
      this.say(`“${query.name}” was not deleted.`);
    }
  }

  async undo(queries: SavedQuery[]): Promise<void> {
    this.focusSearch();
    try {
      await this.storage.restore(queries);
      this.message$.next(null);
    } catch (error) {
      this.say(error instanceof StorageFullError ? 'Not restored: there is no free space.' : 'The query was not restored.');
    }
  }

  async renameFolder(row: SavedQuery): Promise<void> {
    await this.child(RenameFolderDialogComponent, { scope: this.scopeOf(row) },
      'block overflow-hidden p-0 sm:max-w-[420px] motion-reduce:animate-none');
  }

  async deleteFolder(row: SavedQuery): Promise<void> {
    const scope = this.scopeOf(row);
    const confirmed = await this.child<boolean, object>(DeleteFolderDialogComponent, { scope },
      'sm:max-w-[420px] motion-reduce:animate-none', { role: 'alertdialog', autoFocus: '[data-autofocus]' });
    if (!confirmed) return;

    try {
      await this.storage.remove(scope.members.map(query => query.id));
      this.message$.next(null);
    } catch {
      this.say(`“${scope.folder}” was not deleted.`);
    }
  }

  exportAll(): void {
    this.files.save(exportFileName(new Date()), exportText(this.queries), 'application/json');
  }

  async importFile(): Promise<void> {
    this.message$.next(null);
    const file = await this.files.pickTextFile('.json').catch((error: UnreadableFileError) => {
      this.say(`“${error.fileName}” could not be read.`);
      return null;
    });
    this.focusSearch();
    if (!file) return;

    const read = readExportText(file.text);
    if (read.kind !== 'queries') {
      this.say(read.kind === 'newer'
        ? `“${file.name}” was made by a newer version. Update the app to import it.`
        : `“${file.name}” is not an export of saved queries.`);
      return;
    }

    try {
      const existing = await this.storage.list();
      const plan = planImport(existing, read.queries, 'skip', () => crypto.randomUUID());
      let choice: ConflictChoice | undefined = 'skip';
      if (plan.conflicts.length) {
        const context: ImportConflictsContext = {
          total: read.queries.length,
          added: read.queries.length - plan.same - plan.conflicts.length,
          same: plan.same,
          conflicts: plan.conflicts,
          keptName: freeName(existing, plan.conflicts[0])
        };
        choice = await this.child<ConflictChoice, ImportConflictsContext>(ImportConflictsDialogComponent, context,
          'block overflow-hidden p-0 sm:max-w-[460px] motion-reduce:animate-none', { autoFocus: '[data-autofocus]' });
      }
      if (choice) await this.write(read.queries, choice, new Set(existing.map(query => query.id)));
    } catch (error) {
      this.say(error instanceof StorageFullError
        ? 'Nothing was imported: there is no free space.'
        : 'Nothing was imported: the saved queries could not be written.');
    }
  }

  private async write(queries: Parameters<SavedQueryStorage['import']>[0], choice: ConflictChoice, before: Set<string>) {
    const { writes, same } = await this.storage.import(queries, choice);
    const current = this.environment;
    const others = current
      ? writes.filter(query => query.environment && !sameEnvironment(query.environment, current)).length
      : 0;
    const added = writes.filter(query => !before.has(query.id));

    this.imported$.next(new Set(added.map(query => query.id)));
    this.reveal = added.length ? added[0].id : null;
    if (current && added.some(query => query.environment && !sameEnvironment(query.environment, current))) {
      this.all$.next(true);
    }
    const imported = `Imported ${writes.length} ${writes.length === 1 ? 'query' : 'queries'}`
      + (others ? `, ${others} for other environments.` : '.');
    this.say(same ? `${imported} ${same} ${same === 1 ? 'was' : 'were'} already here.` : imported);
  }

  private say(text: string): void {
    this.message$.next({ kind: 'text', text });
  }

  private scopeOf(row: SavedQuery) {
    return folderScope(this.queries, row, { current: this.environment, all: this.all$.value, search: this.search$.value });
  }

  /** The environment of the tab, the recent ones and those of the saved queries */
  private async knownEnvironments(): Promise<SavedEnvironment[]> {
    const recent = await this.connections.getEnvironments().catch(() => []);
    const known = new Map<string, SavedEnvironment>();
    const others = [
      ...recent.map(environment => savedEnvironment(environment)),
      ...this.queries.map(query => query.environment)
    ].filter((environment): environment is SavedEnvironment => !!environment)
      .sort((first, second) => first.name.localeCompare(second.name));

    for (const environment of this.environment ? [this.environment, ...others] : others) {
      const key = environmentKey(environment);
      if (!known.has(key)) known.set(key, environment);
    }
    return [...known.values()];
  }

  private async child<TResult, TContext>(component: new (...args: never[]) => unknown, context: TContext, contentClass: string,
    options: { role?: 'alertdialog', autoFocus?: string } = {}): Promise<TResult | undefined> {
    // The dialog gives the focus back to where it was
    this.focusSearch();
    this.childOpen = true;
    const dialogRef = this.dialog.open<TResult, TContext>(component,
      { context, contentClass, autoFocus: 'dialog', showCloseButton: options.role !== 'alertdialog', ...options });
    try {
      return await firstValueFrom(dialogRef.closed$, { defaultValue: undefined });
    } finally {
      this.childOpen = false;
    }
  }

  focusSearch(): void {
    this.host.querySelector<HTMLInputElement>('input[brnCommandInput]')?.focus();
  }

  // The same row stays active when the list is read again, or the one at its place when it is gone
  private keepActiveRow(search: string): void {
    const manager = this.command?.keyManager;
    const id = manager?.activeItem?.safeValue();
    const index = search === this.lastSearch ? manager?.activeItemIndex ?? 0 : 0;
    const keep = search === this.lastSearch ? id : undefined;
    this.lastSearch = search;

    afterNextRender(() => {
      const items = this.command?.items() ?? [];
      const reveal = this.reveal;
      const wanted = reveal ?? keep;
      const found = items.findIndex(item => item.safeValue() === wanted);
      if (reveal && found >= 0) this.reveal = null;
      this.command?.keyManager.setActiveItem(found >= 0 ? found : Math.max(0, Math.min(index, items.length - 1)));
    }, { injector: this.injector });
  }
}
