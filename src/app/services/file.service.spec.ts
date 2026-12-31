import { TestBed } from '@angular/core/testing';
import { FileService, UnreadableFileError, safeFileName } from './file.service';

describe('FileService', () => {
  /** The window of the system stays closed, and the test answers it through the input */
  function openWindow() {
    const click = vi.spyOn(HTMLInputElement.prototype, 'click').mockReturnValue(undefined);
    const picked = TestBed.inject(FileService).pickTextFile('.xml');
    return { picked, input: click.mock.contexts[0] as HTMLInputElement };
  }

  it('reads the picked file', async () => {
    const { picked, input } = openWindow();
    const transfer = new DataTransfer();
    transfer.items.add(new File(['<fetch />'], 'a.xml'));
    input.files = transfer.files;
    input.dispatchEvent(new Event('change'));

    expect(await picked).toEqual({ name: 'a.xml', text: '<fetch />' });
  });

  it('says which file could not be read (PER-349)', async () => {
    const { picked, input } = openWindow();
    const transfer = new DataTransfer();
    transfer.items.add(new File(['<fetch />'], 'a.xml'));
    input.files = transfer.files;
    vi.spyOn(File.prototype, 'text').mockRejectedValue(new DOMException('NotReadableError'));
    input.dispatchEvent(new Event('change'));

    await expect(picked).rejects.toEqual(new UnreadableFileError('a.xml'));
    await expect(picked).rejects.toHaveProperty('fileName', 'a.xml');
  });

  it('clicks no element of the page, which would close an open dialog (PER-349)', () => {
    const clicks = vi.fn();
    document.body.addEventListener('click', clicks, true);

    void TestBed.inject(FileService).pickTextFile('.xml');

    document.body.removeEventListener('click', clicks, true);
    expect(clicks).not.toHaveBeenCalled();
  });

  it('gives nothing when the window is cancelled', async () => {
    const { picked, input } = openWindow();
    input.dispatchEvent(new Event('cancel'));

    expect(await picked).toBeNull();
  });

  it('downloads the text under the name', async () => {
    let download: { name: string, href: string } | null = null;
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      download = { name: this.download, href: this.href };
    });
    const blobs: Blob[] = [];
    vi.spyOn(URL, 'createObjectURL').mockImplementation(blob => {
      blobs.push(blob as Blob);
      return 'blob:test';
    });

    TestBed.inject(FileService).save('a.xml', '<fetch />', 'application/xml');

    expect(download).toEqual({ name: 'a.xml', href: 'blob:test' });
    expect(await blobs[0].text()).toBe('<fetch />');
  });

  it('keeps a file name the system accepts', () => {
    expect(safeFileName('Sales: won / lost?', 'query')).toBe('Sales- won - lost-');
    expect(safeFileName('  ..  ', 'query')).toBe('query');
  });
});
