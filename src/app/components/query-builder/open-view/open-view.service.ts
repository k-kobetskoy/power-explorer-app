import { Injectable, inject } from '@angular/core';
import { HlmDialogService } from '@spartan-ng/helm/dialog';
import { take } from 'rxjs';
import { NotificationService } from 'src/app/services/notification.service';
import { SessionStore } from 'src/app/services/session-store';
import { TabCommands } from '../../../tabs/tab-commands';
import { BuilderCommandsService } from '../services/builder-commands.service';
import { QueryLoaderService } from '../services/query-loader.service';
import { UnparsedEditsService } from '../services/unparsed-edits.service';
import { QueryStore } from '../store/query-store';
import { OpenViewContext, OpenViewDialogComponent, OpenViewResult, OpenedView } from './open-view-dialog.component';

/** Opens a Dataverse view: asks which one, and puts its query into this tab or a new one. */
@Injectable()
export class OpenViewService {
  private readonly dialog = inject(HlmDialogService);
  private readonly store = inject(QueryStore);
  private readonly session = inject(SessionStore);
  private readonly unparsedEdits = inject(UnparsedEditsService);
  private readonly commands = inject(BuilderCommandsService);
  private readonly notifications = inject(NotificationService);
  private readonly loader = inject(QueryLoaderService);
  private readonly tabs = inject(TabCommands);
  private isOpen = false;

  open(): void {
    if (this.isOpen) return;
    this.isOpen = true;
    // A form field applies its text as the focus leaves, which decides whether the tab is still empty
    this.commands.leaveFormField();
    const inNewTab = !(this.session.environment && this.store.isUntouched && !this.unparsedEdits.hasEdits);

    this.dialog.open<OpenViewResult, OpenViewContext>(OpenViewDialogComponent, {
      context: { inNewTab },
      contentClass: 'block overflow-hidden p-0 sm:max-w-[560px] motion-reduce:animate-none',
      // Takes the focus out of the page; the dialog then moves it to the right control
      autoFocus: 'dialog'
    }).closed$.pipe(take(1)).subscribe(result => {
      this.isOpen = false;
      if (result) this.handle(result);
    });
  }

  load({ name, xml }: OpenedView, inNewTab: boolean): void {
    // Quick find views have a placeholder where the typed search text goes
    if (this.loader.load({ name, xml }, inNewTab) && xml.includes('{0}')) {
      this.notifications.showWarning('This view has {0} in place of the search text.');
    }
  }

  private handle(result: OpenViewResult): void {
    if (result === 'choose-environment') {
      this.tabs.actions?.changeEnvironment();
    } else if (result.sessionId) {
      const { account, environment } = this.session;
      this.tabs.actions?.openConnected(result.sessionId, { account, environment: environment! },
        injector => injector.get(OpenViewService).load(result, true));
    } else {
      this.load(result, false);
    }
  }
}
