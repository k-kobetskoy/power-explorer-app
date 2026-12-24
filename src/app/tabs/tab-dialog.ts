import { Dialog, DialogConfig, DialogRef } from '@angular/cdk/dialog';
import { ComponentType } from '@angular/cdk/portal';
import { Injectable, OnDestroy, TemplateRef } from '@angular/core';

/**
 * The CDK dialog of one tab: its dialogs are created with the services of the tab. A nested `Dialog` keeps its open
 * dialogs in the list of its parent, so destroying it closes none of them: this one remembers its own.
 */
@Injectable()
export class TabDialog extends Dialog implements OnDestroy {
  private readonly ownDialogs = new Set<DialogRef<unknown, unknown>>();

  override open<R = unknown, D = unknown, C = unknown>(
    content: ComponentType<C> | TemplateRef<C>,
    config?: DialogConfig<D, DialogRef<R, C>>
  ): DialogRef<R, C> {
    const dialogRef = super.open<R, D, C>(content, config);
    const own = dialogRef as DialogRef<unknown, unknown>;
    this.ownDialogs.add(own);
    dialogRef.closed.subscribe(() => this.ownDialogs.delete(own));
    return dialogRef;
  }

  /** Closes at once, without the animation: the services the dialogs use are about to be destroyed. */
  closeOwnDialogs(): void {
    [...this.ownDialogs].forEach(dialogRef => dialogRef.close());
  }

  override ngOnDestroy(): void {
    this.closeOwnDialogs();
    super.ngOnDestroy();
  }
}
