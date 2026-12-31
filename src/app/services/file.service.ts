import { Injectable } from '@angular/core';

export interface TextFile {
  name: string;
  text: string;
}

/** A picked file that the system does not let us read */
export class UnreadableFileError extends Error {
  constructor(readonly fileName: string) {
    super('The file could not be read');
  }
}

const INVALID_IN_FILE_NAME = /[\\/:*?"<>|\p{Cc}]/gu;

/** A name with what a file system refuses replaced by `-` */
export function safeFileName(name: string, fallback: string): string {
  const safe = name.replace(INVALID_IN_FILE_NAME, '-').replace(/^[\s.]+|[\s.]+$/g, '');
  return safe || fallback;
}

/**
 * Reads and writes files of the user. It needs neither the main process nor a permission of the extension: a file input
 * reads, a download writes.
 */
@Injectable({ providedIn: 'root' })
export class FileService {
  /** The input of the window that is open, held so it is not collected before the answer */
  private picker: HTMLInputElement | null = null;

  /** Null when the user closed the window of the system without a file. Rejects with `UnreadableFileError` */
  pickTextFile(accept: string): Promise<TextFile | null> {
    // Not added to the page: a click there would count as a click outside an open dialog, and close it
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    this.picker = input;

    return new Promise<File | null>(resolve => {
      input.addEventListener('change', () => resolve(input.files?.[0] ?? null));
      input.addEventListener('cancel', () => resolve(null));
      input.click();
    })
      .then(async file => file && {
        name: file.name,
        text: await file.text().catch(() => Promise.reject(new UnreadableFileError(file.name)))
      })
      .finally(() => this.picker = null);
  }

  /** The app does not learn whether the file was written: the user may cancel the window of the system */
  save(name: string, text: string, type: string): void {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([text], { type }));
    link.download = name;
    link.click();
    // The download has taken the address by the next task
    setTimeout(() => URL.revokeObjectURL(link.href));
  }
}
