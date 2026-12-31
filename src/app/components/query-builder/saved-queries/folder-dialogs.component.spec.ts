import { DIALOG_DATA } from '@angular/cdk/dialog';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { BrnDialogRef } from '@spartan-ng/brain/dialog';
import { RenameFolderDialogComponent } from './folder-dialogs.component';
import { folderScope } from './saved-query-list';
import { SavedQueryStorage } from './saved-query-storage';
import { CONTOSO, deleteSavedQueries, imported } from './saved-query-testing';

describe('RenameFolderDialogComponent (PER-349)', () => {
  let fixture: ComponentFixture<RenameFolderDialogComponent>;
  let close: ReturnType<typeof vi.fn>;

  const element = () => fixture.nativeElement as HTMLElement;
  const text = () => element().textContent!.replace(/\s+/g, ' ');
  const submit = () => element().querySelector<HTMLButtonElement>('button[type="submit"]')!;

  function type(name: string): void {
    const input = element().querySelector('input')!;
    input.value = name;
    input.dispatchEvent(new Event('input'));
  }

  /** The list is read from the storage, which answers after the change detection */
  async function shows(expected: () => void): Promise<void> {
    await vi.waitFor(() => {
      fixture.detectChanges();
      expected();
    });
  }

  beforeEach(async () => {
    await deleteSavedQueries();
    close = vi.fn();
    const context = {};
    TestBed.configureTestingModule({
      providers: [
        { provide: DIALOG_DATA, useValue: context },
        { provide: BrnDialogRef, useValue: { close, titleId: () => 'title' } }
      ]
    });
    const storage = TestBed.inject(SavedQueryStorage);
    const row = await storage.create(imported('Won', { folder: 'Sales' }));
    await storage.create(imported('Open cases', { folder: 'Support' }));
    Object.assign(context, { scope: folderScope(await storage.list(), row, { current: CONTOSO, all: false, search: '' }) });
    fixture = TestBed.createComponent(RenameFolderDialogComponent);
  });

  it('cannot rename to the name of another folder, and says so while the name is typed', async () => {
    await shows(() => expect(submit().disabled).toBe(false));

    type('support');

    await shows(() => expect(text()).toContain('There is already a folder “support”.'));
    expect(submit().disabled).toBe(true);
  });

  it('takes a free name, and the same name in another case', async () => {
    type('SALES');
    await shows(() => expect(submit().disabled).toBe(false));
    expect(text()).not.toContain('There is already a folder');

    submit().click();

    await vi.waitFor(() => expect(close).toHaveBeenCalledWith(true));
  });
});
