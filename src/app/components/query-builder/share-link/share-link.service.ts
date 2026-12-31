import { Injectable, inject } from '@angular/core';
import { HlmDialogService } from '@spartan-ng/helm/dialog';
import { firstValueFrom } from 'rxjs';
import { parseEnvironmentUrl } from '../../../services/environment-url';
import { SessionStore } from '../../../services/session-store';
import { SavedQueriesService } from '../saved-queries/saved-queries.service';
import { ShareLinkContext, ShareLinkDialogComponent, ShareLinkResult } from './share-link-dialog.component';

/** Sharing the query of a tab */
@Injectable()
export class ShareLinkService {
  private readonly dialog = inject(HlmDialogService);
  private readonly savedQueries = inject(SavedQueriesService);
  private readonly session = inject(SessionStore);

  async share(): Promise<void> {
    const xml = this.savedQueries.textToShare();
    if (xml === null) return;

    const context: ShareLinkContext = {
      xml,
      environment: parseEnvironmentUrl(this.session.environment?.url ?? '')?.url ?? null,
      accountId: this.session.account?.homeAccountId
    };
    const dialogRef = this.dialog.open<ShareLinkResult, ShareLinkContext>(ShareLinkDialogComponent, {
      context,
      contentClass: 'block overflow-hidden p-0 sm:max-w-[460px] motion-reduce:animate-none',
      autoFocus: '[data-autofocus]'
    });
    if (await firstValueFrom(dialogRef.closed$, { defaultValue: undefined }) === 'save-file') {
      await this.savedQueries.saveToFile();
    }
  }
}
