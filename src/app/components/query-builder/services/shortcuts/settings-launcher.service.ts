import { Injectable } from '@angular/core';

/** Lets the shortcut table open Settings without knowing the menu that owns the window. */
@Injectable({ providedIn: 'root' })
export class SettingsLauncherService {
  private opener: (() => void) | undefined;

  register(opener: () => void): () => void {
    this.opener = opener;
    return () => {
      if (this.opener === opener) this.opener = undefined;
    };
  }

  open(): void {
    this.opener?.();
  }
}
