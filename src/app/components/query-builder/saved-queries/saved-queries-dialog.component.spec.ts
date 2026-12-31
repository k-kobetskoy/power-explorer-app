import { DIALOG_DATA } from '@angular/cdk/dialog';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { BrnDialogRef } from '@spartan-ng/brain/dialog';
import { HlmDialogService } from '@spartan-ng/helm/dialog';
import { of } from 'rxjs';
import { ConnectionStore } from 'src/app/platform/connection-store';
import { PlatformInfo } from 'src/app/platform/platform-info';
import { FileService, UnreadableFileError } from 'src/app/services/file.service';
import { SavedQueriesContext, SavedQueriesDialogComponent } from './saved-queries-dialog.component';
import { SavedQueryStorage } from './saved-query-storage';
import { CONTOSO, FABRIKAM, deleteSavedQueries, imported, saved } from './saved-query-testing';
import { exportText } from './saved-query-transfer';

describe('SavedQueriesDialogComponent (PER-349)', () => {
  let context: SavedQueriesContext;
  let fixture: ComponentFixture<SavedQueriesDialogComponent>;
  let storage: SavedQueryStorage;
  let close: ReturnType<typeof vi.fn>;
  let files: { pickTextFile: ReturnType<typeof vi.fn>, save: ReturnType<typeof vi.fn> };
  let answer: unknown;

  const element = () => fixture.nativeElement as HTMLElement;
  const text = () => element().textContent!.replace(/\s+/g, ' ');
  const names = () => Array.from(element().querySelectorAll('.view-row .name'), row => row.textContent!.trim());
  const button = (label: string) => Array.from(element().querySelectorAll('button'))
    .find(candidate => candidate.textContent!.trim() === label)!;
  const exportFile = (...queries: Parameters<typeof saved>[]) =>
    ({ name: 'x.json', text: exportText(queries.map(([name, more]) => saved(name, more))) });

  /** The list is read from the storage, which answers after the change detection */
  async function shows(expected: () => void): Promise<void> {
    await vi.waitFor(() => {
      fixture.detectChanges();
      expected();
    });
  }

  async function open(): Promise<void> {
    fixture = TestBed.createComponent(SavedQueriesDialogComponent);
    await shows(() => expect(element().querySelector('.footer')).not.toBeNull());
  }

  beforeEach(async () => {
    await deleteSavedQueries();
    context = { inNewTab: false, linkedId: null, environment: CONTOSO };
    close = vi.fn();
    files = { pickTextFile: vi.fn(async () => null), save: vi.fn() };
    answer = undefined;

    TestBed.configureTestingModule({
      providers: [
        { provide: DIALOG_DATA, useValue: context },
        { provide: BrnDialogRef, useValue: { close, titleId: () => 'title' } },
        { provide: HlmDialogService, useValue: { open: () => ({ closed$: of(answer) }) } },
        { provide: FileService, useValue: files },
        { provide: ConnectionStore, useValue: { getEnvironments: async () => [] } },
        { provide: PlatformInfo, useValue: { kind: 'desktop' } }
      ]
    });
    storage = TestBed.inject(SavedQueryStorage);
  });

  it('shows the queries of the environment of the tab, and all of them on request', async () => {
    await storage.create(imported('Here'));
    await storage.create(imported('Everywhere', { environment: null }));
    await storage.create(imported('There', { environment: FABRIKAM }));

    await open();
    await shows(() => expect(names()).toEqual(['Everywhere', 'Here']));
    expect(text()).toContain('Opens in this tab, in Contoso Dev.');

    button('All').click();
    await shows(() => expect(names()).toEqual(['Here', 'There', 'Everywhere']));
  });

  it('gives the picked query', async () => {
    const query = await storage.create(imported('Here'));
    await open();
    await shows(() => expect(names()).toEqual(['Here']));

    element().querySelector<HTMLElement>('.view-row')!.click();

    expect(close).toHaveBeenCalledWith(query);
  });

  it('imports a file without conflicts at once and counts what was there', async () => {
    await storage.create(imported('Here'));
    files.pickTextFile.mockResolvedValue(exportFile(['Here'], ['New'], ['There', { environment: FABRIKAM }]));
    await open();

    button('Import…').click();

    await shows(() => expect(text()).toContain('Imported 2 queries, 1 for other environments. 1 was already here.'));
    await shows(() => expect(names()).toEqual(['Here', 'New', 'There']));
    expect(element().querySelectorAll('.badge')).toHaveLength(2);
  });

  it('leaves no trace when the import is cancelled over taken names', async () => {
    await storage.create(imported('Here'));
    const before = await storage.list();
    files.pickTextFile.mockResolvedValue(exportFile(['Here', { xml: '<fetch top="1" />' }], ['New']));
    await open();

    button('Import…').click();
    await vi.waitFor(() => expect(files.pickTextFile).toHaveBeenCalled());
    // The dialog about the names closes without a choice
    await new Promise(resolve => setTimeout(resolve, 100));

    expect(await storage.list()).toEqual(before);
    expect(text()).not.toContain('Imported');
  });

  it('keeps both when the user says so', async () => {
    await storage.create(imported('Here'));
    files.pickTextFile.mockResolvedValue(exportFile(['Here', { xml: '<fetch top="1" />' }]));
    answer = 'keep';
    await open();

    button('Import…').click();

    await shows(() => expect(names()).toEqual(['Here', 'Here (2)']));
  });

  it('says why a file is not imported', async () => {
    files.pickTextFile.mockResolvedValue({ name: 'x.json', text: '{"format":"other"}' });
    await open();

    button('Import…').click();

    await shows(() => expect(text()).toContain('“x.json” is not an export of saved queries.'));
    expect(await storage.list()).toEqual([]);
  });

  it('says that a picked file could not be read', async () => {
    files.pickTextFile.mockRejectedValue(new UnreadableFileError('x.json'));
    await open();

    button('Import…').click();

    await shows(() => expect(text()).toContain('“x.json” could not be read.'));
  });

  it('deletes at once and brings the query back on Undo', async () => {
    await storage.create(imported('Here'));
    await open();
    await shows(() => expect(names()).toEqual(['Here']));

    await fixture.componentInstance.remove((await storage.list())[0]);
    await shows(() => expect(names()).toEqual([]));
    expect(text()).toContain('Deleted “Here”.');

    button('Undo').click();
    await shows(() => expect(names()).toEqual(['Here']));
  });
});
