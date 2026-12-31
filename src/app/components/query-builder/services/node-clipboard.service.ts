import { Injectable, inject } from '@angular/core';
import { NotificationService } from 'src/app/services/notification.service';
import { nodeOf } from '../core/command';
import { nodesOf, pastePlace, readClipping } from '../core/paste';
import { render } from '../core/render';
import { pasteNodes, removeNode } from '../core/structure-commands';
import { QueryStore } from '../store/query-store';
import { firstOfMessages } from './xml-parsing-services/fetch-xml-reader';
import { ShortcutDispatcherService } from './shortcuts/shortcut-dispatcher.service';
import { ShortcutKeysService } from './shortcuts/shortcut-keys.service';
import { isMacPlatform, keysLabel } from './shortcuts/shortcut-table';
import { SkipValidationService } from './skip-validation.service';

/** One toast for every refusal: a new one takes the place of the old one. */
const REFUSAL_TOAST = 'node-clipboard';

/**
 * Cut, Copy and Paste of nodes as FetchXML text. The keys of the tree use the clipboard events of the browser, which
 * need no permission in the extension. The row menu has no such event and asks the clipboard itself.
 */
@Injectable()
export class NodeClipboardService {
  private readonly store = inject(QueryStore);
  private readonly notifications = inject(NotificationService);
  private readonly skipValidation = inject(SkipValidationService);
  private readonly shortcuts = inject(ShortcutDispatcherService);
  private readonly keys = inject(ShortcutKeysService);

  /** A `copy`, `cut` or `paste` event while the tree has the focus: it is about the selected node. */
  handle(event: ClipboardEvent): void {
    const data = event.clipboardData;
    if (!data) return;

    // Also on a refusal: nothing else, such as the editor with a selection of its own, may take the event
    event.preventDefault();
    const id = this.store.state.selectedId;

    if (event.type === 'paste') {
      this.insert(id, data.getData('text/plain'));
    } else if (event.type === 'copy') {
      data.setData('text/plain', this.textOf(id));
      this.report('copy-node', 'Copy');
    } else if (id === this.store.state.tree.id) {
      this.report('cut-node', `Can't cut ${this.store.state.tree.tag}`, true);
    } else {
      data.setData('text/plain', this.textOf(id));
      this.removeCut(id);
    }
  }

  async copy(id: string): Promise<void> {
    if (await this.write(id, 'Could not copy the node.')) this.report('copy-node', 'Copy');
  }

  /** Removes the node only after it is on the clipboard. */
  async cut(id: string): Promise<void> {
    if (await this.write(id, 'Could not cut the node.')) this.removeCut(id);
  }

  async paste(id: string): Promise<void> {
    let text: string;
    try {
      text = await navigator.clipboard.readText();
    } catch {
      const keys = keysLabel(this.keys.keysOf('paste-node')[0], isMacPlatform());
      this.refuse(`The browser did not allow reading the clipboard. Press ${keys} instead.`);
      return;
    }
    this.insert(id, text);
  }

  private textOf(id: string): string {
    return render(nodeOf(this.store.state, id)!).text;
  }

  private async write(id: string, failure: string): Promise<boolean> {
    try {
      await navigator.clipboard.writeText(this.textOf(id));
      return true;
    } catch {
      this.notifications.showError(failure, undefined, undefined, undefined, REFUSAL_TOAST);
      return false;
    }
  }

  private removeCut(id: string): void {
    this.store.dispatch(removeNode(id, { select: 'next' }), { after: () => this.report('cut-node', 'Cut') });
  }

  private insert(targetId: string, text: string): void {
    // The node of the menu can be gone by the time the clipboard answers
    if (!nodeOf(this.store.state, targetId)) return;

    const clipping = readClipping(text, { unknownAttributes: this.skipValidation.value ? 'warning' : 'error' });
    if ('refusal' in clipping) {
      this.refuse(clipping.refusal);
      return;
    }

    const place = pastePlace(this.store.state.tree, targetId, nodesOf(clipping.elements));
    if ('refusal' in place) {
      this.refuse(place.refusal);
      return;
    }

    const warnings = clipping.warnings(nodeOf(this.store.state, place.parentId)!.tag);
    this.store.dispatch(pasteNodes(targetId, clipping.elements), {
      after: () => {
        this.report('paste-node', 'Paste');
        if (warnings.length) {
          this.notifications.showWarning(`Pasted with a warning. ${firstOfMessages(warnings)}`);
        }
      }
    });
  }

  private refuse(reason: string): void {
    this.notifications.showError(`Not pasted. ${reason}`, undefined, undefined, undefined, REFUSAL_TOAST);
  }

  private report(id: string, text: string, muted = false): void {
    this.shortcuts.reportCommand(id, { text, muted });
  }
}
