import { AsyncPipe } from '@angular/common';
import {
  ChangeDetectionStrategy, Component, DestroyRef, ElementRef, EventEmitter, Output, inject
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideLink, lucideX } from '@ng-icons/lucide';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { HlmDialogService } from '@spartan-ng/helm/dialog';
import { take } from 'rxjs';
import { ConnectionsDesktopComponent } from '../../toolbar/connections/connections-desktop/connections-desktop.component';
import { SharedForState } from './shared-for';

/** The row above the query text that names the environment a shared query is for. It never connects by itself */
@Component({
  selector: 'app-shared-query-strip',
  imports: [AsyncPipe, NgIcon, HlmButtonImports],
  providers: [provideIcons({ lucideLink, lucideX })],
  template: `
    @if (sharedFor.offer$ | async; as offer) {
      <div class="strip" data-testid="shared-query-strip">
        <ng-icon class="mark" name="lucideLink" aria-hidden="true" />
        <span class="text" [title]="offer.host">Shared for {{ offer.host }}</span>
        <button hlmBtn variant="link" size="sm" type="button" class="h-auto flex-none p-0 px-1 text-xs"
          [attr.aria-label]="offer.connected ? 'Switch environment' : 'Connect to an environment'" (click)="connect(offer.host)">
          {{ offer.connected ? 'Switch' : 'Connect' }}
        </button>
        <button hlmBtn variant="ghost" size="sm" type="button" class="size-5 flex-none p-0" aria-label="Hide"
          (click)="sharedFor.clear()">
          <ng-icon name="lucideX" size="14" aria-hidden="true" />
        </button>
      </div>
    }
  `,
  styles: `
    :host {
      display: block;
      flex: none;
    }

    .strip {
      display: flex;
      align-items: center;
      gap: 6px;
      box-sizing: border-box;
      height: 28px;
      padding: 0 8px 0 12px;
      border-bottom: 1px solid var(--border);
      font-size: 12px;
    }

    .mark {
      flex: none;
      font-size: 14px;
    }

    .text {
      flex: 1;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class SharedQueryStripComponent {
  readonly sharedFor = inject(SharedForState);
  private readonly dialog = inject(HlmDialogService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly element: HTMLElement = inject(ElementRef).nativeElement;

  /** The row is gone, and the focus was in it or in the dialog that it opened */
  @Output() readonly focusLost = new EventEmitter<void>();

  private offered = false;
  private connecting = false;

  constructor() {
    // Subscribed before the template is, so the row is still on the page here
    this.sharedFor.offer$.pipe(takeUntilDestroyed()).subscribe(offer => {
      const gone = this.offered && !offer;
      this.offered = !!offer;
      if (gone && !this.connecting && this.element.contains(document.activeElement)) this.focusLost.emit();
    });
  }

  connect(host: string): void {
    const dialog = this.dialog.open(ConnectionsDesktopComponent, {
      contentClass: 'max-h-[min(800px,calc(100vh-2rem))] overflow-hidden p-0 sm:max-w-[560px]',
      autoFocus: 'dialog',
      context: { search: host }
    });
    this.connecting = true;
    dialog.closed$.pipe(take(1), takeUntilDestroyed(this.destroyRef)).subscribe(() => {
      this.connecting = false;
      // The dialog gives the focus back to its button, which goes away with the row
      const focused = document.activeElement;
      if (!this.offered && (focused === document.body || this.element.contains(focused))) this.focusLost.emit();
    });
  }
}
