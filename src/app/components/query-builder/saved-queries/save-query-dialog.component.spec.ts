import { DIALOG_DATA } from '@angular/cdk/dialog';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { BrnDialogRef } from '@spartan-ng/brain/dialog';
import { FileService } from 'src/app/services/file.service';
import { SaveQueryContext, SaveQueryDialogComponent } from './save-query-dialog.component';
import { SavedQuery } from './saved-query';
import { SavedQueryStorage, StorageFullError } from './saved-query-storage';
import { CONTOSO, deleteSavedQueries, imported } from './saved-query-testing';

const NEW_TEXT = '<fetch top="1" />';

describe('SaveQueryDialogComponent (PER-349)', () => {
  let fixture: ComponentFixture<SaveQueryDialogComponent>;
  let storage: SavedQueryStorage;
  let close: ReturnType<typeof vi.fn>;
  let holder: SavedQuery;
  let context: SaveQueryContext;

  const element = () => fixture.nativeElement as HTMLElement;
  const text = () => element().textContent!.replace(/\s+/g, ' ');
  const submit = () => element().querySelector<HTMLButtonElement>('[data-submit]')!;
  const texts = async () => (await storage.list()).map(query => [query.name, query.xml]).sort();
  const enterInName = () => element().querySelector('#save-query-name')!
    .dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));

  /** The list is read from the storage, which answers after the change detection */
  async function shows(expected: () => void): Promise<void> {
    await vi.waitFor(() => {
      fixture.detectChanges();
      expected();
    });
  }

  const open = () => fixture = TestBed.createComponent(SaveQueryDialogComponent);

  /** Presses the button while the write is under way, and lets the write fail */
  async function pressAndFail(write: 'create' | 'place'): Promise<void> {
    let fail!: (error: Error) => void;
    vi.spyOn(storage, write).mockReturnValue(new Promise<SavedQuery>((_, reject) => fail = reject));
    await shows(() => expect(submit().disabled).toBe(false));
    submit().focus();
    submit().click();
    fixture.detectChanges();
    // The browser takes the focus from a disabled button only when it draws the next frame
    await new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve)));
    fail(new StorageFullError());
    await shows(() => expect(text()).toContain('Not saved: there is no free space.'));
  }

  beforeEach(async () => {
    await deleteSavedQueries();
    close = vi.fn();
    context = { title: 'Save query', environment: CONTOSO, folder: 'Sales', name: 'Won', xml: NEW_TEXT };
    TestBed.configureTestingModule({
      providers: [
        { provide: DIALOG_DATA, useValue: context },
        { provide: BrnDialogRef, useValue: { close, titleId: () => 'title' } },
        { provide: FileService, useValue: { save: vi.fn() } }
      ]
    });
    storage = TestBed.inject(SavedQueryStorage);
    holder = await storage.create(imported('Won', { folder: 'Sales' }));
  });

  it('says where the name is taken and offers to replace', async () => {
    open();

    await shows(() => expect(text()).toContain('“Won” is already in Sales. Replace it, or change the name.'));
    expect(submit().textContent!.trim()).toBe('Replace');
  });

  it('moves the focus to Replace on Enter and writes nothing', async () => {
    open();
    await shows(() => expect(submit().textContent!.trim()).toBe('Replace'));

    enterInName();

    expect(document.activeElement).toBe(submit());
    expect(close).not.toHaveBeenCalled();
    expect(await texts()).toEqual([['Won', '<fetch />']]);
  });

  it('writes the text into the query that has the name after Replace', async () => {
    open();
    await shows(() => expect(submit().textContent!.trim()).toBe('Replace'));

    submit().click();

    await vi.waitFor(() => expect(close).toHaveBeenCalledWith(expect.objectContaining({ id: holder.id })));
    expect(await texts()).toEqual([['Won', NEW_TEXT]]);
  });

  it('keeps the focus on the button when the save fails', async () => {
    context.name = 'Lost';
    open();

    await pressAndFail('create');

    expect(document.activeElement).toBe(submit());
  });

  it('keeps the focus on the button when a rename or move fails', async () => {
    const moving = await storage.create(imported('Lost', { folder: 'Sales' }));
    Object.assign(context, { title: 'Rename or move', moving, environments: [CONTOSO], name: 'Left' });
    open();

    await pressAndFail('place');

    expect(document.activeElement).toBe(submit());
  });

  it('does not let a query take the name of another one by a rename', async () => {
    const moving = await storage.create(imported('Lost', { folder: 'Sales' }));
    Object.assign(context, { title: 'Rename or move', moving, environments: [CONTOSO] });
    open();

    await shows(() => expect(text()).toContain('“Won” is already in Sales.'));
    expect(submit().disabled).toBe(true);
  });
});
