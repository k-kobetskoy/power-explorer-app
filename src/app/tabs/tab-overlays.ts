import { ComponentType } from '@angular/cdk/portal';
import { Injectable, TemplateRef, ViewContainerRef } from '@angular/core';
import { BrnOverlayOptions, BrnOverlayRef, BrnOverlayService } from '@spartan-ng/brain/overlay';

/**
 * The lists and popovers of one tab. They are drawn outside the page and a blur does not close them, so a tab that
 * leaves the screen has to close them itself.
 */
@Injectable()
export class TabOverlayService extends BrnOverlayService {
  private readonly ownOverlays = new Set<BrnOverlayRef<unknown>>();

  override open<OverlayContext, OverlayResult = unknown>(
    content: ComponentType<unknown> | TemplateRef<unknown>,
    vcr?: ViewContainerRef,
    context?: OverlayContext,
    options?: Partial<BrnOverlayOptions>
  ): BrnOverlayRef<OverlayResult> {
    const overlayRef = super.open<OverlayContext, OverlayResult>(content, vcr, context, options);
    const own = overlayRef as BrnOverlayRef<unknown>;
    this.ownOverlays.add(own);
    overlayRef.closed$.subscribe(() => this.ownOverlays.delete(own));
    return overlayRef;
  }

  /** At once, without the animation: the view leaves the document right after. */
  closeOwnOverlays(): void {
    [...this.ownOverlays].forEach(overlayRef => overlayRef.forceClose());
  }
}
