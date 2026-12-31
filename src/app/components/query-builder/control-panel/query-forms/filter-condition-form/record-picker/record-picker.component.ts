import { ChangeDetectionStrategy, ChangeDetectorRef, Component, ElementRef, Injector, afterNextRender, inject, input, output, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { BrnPopover, provideBrnPopoverDefaultOptions } from '@spartan-ng/brain/popover';
import { HlmPopoverImports } from '@spartan-ng/helm/popover';
import { UnparsedEditsService } from '../../../../services/unparsed-edits.service';
import { RecordColumn } from './record-column';
import { RecordPick, RecordSearchComponent } from './record-search.component';

const MAX_HEIGHT = 360;
const OFFSET = 4;
const EDGE = 8;

/** The search popover of a value field. It has the width of the field and opens below it, or above where there is no room. */
@Component({
  selector: 'app-record-picker',
  imports: [HlmPopoverImports, RecordSearchComponent],
  // The content carries the role itself: the popover cannot pass a name to the element it would mark
  providers: [provideBrnPopoverDefaultOptions({ role: null })],
  template: `
    <hlm-popover align="start" [sideOffset]="offset" [autoFocus]="false" [restoreFocus]="false" (closed)="onClosed()">
      <hlm-popover-content #panel *hlmPopoverPortal class="gap-0 overflow-hidden p-0 motion-reduce:animate-none" data-record-picker role="dialog"
        aria-label="Search records" [style.width.px]="width" [style.height.px]="fullHeight ? maxHeight : null" [style.maxHeight.px]="maxHeight">
        @if (column(); as column) {
          <app-record-search [column]="column" [multiple]="multiple()" [selected]="selected()" [initialText]="initialText"
            [currentTable]="currentTable()" (picked)="picked.emit($event)" (dismissed)="dismiss()" />
        }
      </hlm-popover-content>
    </hlm-popover>`,
  styles: [':host { display: contents; }'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class RecordPickerComponent {
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly injector = inject(Injector);

  readonly column = input<RecordColumn | null>(null);
  readonly multiple = input(false);
  readonly selected = input<ReadonlySet<string>>(new Set());
  readonly currentTable = input<string>();

  readonly picked = output<RecordPick>();
  /** Closed by Escape: the field takes the focus back. */
  readonly dismissed = output<void>();
  /** Closed in any way. */
  readonly closed = output<void>();

  private readonly popover = viewChild.required(BrnPopover);
  private readonly panel = viewChild('panel', { read: ElementRef<HTMLElement> });

  readonly offset = OFFSET;
  isOpen = false;
  initialText = '';
  width = 0;
  maxHeight = MAX_HEIGHT;
  // The side is chosen once, and the overlay does not grow afterwards: it is placed at its full height.
  // Above the field its bottom stays in place, so it keeps that height: a shorter list would move the search input
  fullHeight = true;

  constructor() {
    inject(UnparsedEditsService).questionOpened$.pipe(takeUntilDestroyed()).subscribe(() => this.close());
  }

  open(anchor: HTMLElement, text = ''): void {
    if (this.isOpen) return;

    const { top, bottom, width } = anchor.getBoundingClientRect();
    const room = Math.max(window.innerHeight - bottom, top) - OFFSET - EDGE;
    this.maxHeight = Math.min(MAX_HEIGHT, Math.max(room, 0));
    this.width = width;
    this.initialText = text;
    this.isOpen = true;
    this.fullHeight = true;
    this.popover().setOrigin(anchor);
    this.popover().open();
    this.cdr.markForCheck();
    // Asked for after `open()`, so it runs after the overlay found its place
    afterNextRender(() => {
      const panelTop = this.panel()?.nativeElement.getBoundingClientRect().top;
      this.fullHeight = panelTop !== undefined && panelTop < anchor.getBoundingClientRect().top;
      this.cdr.markForCheck();
    }, { injector: this.injector });
  }

  close(): void {
    if (this.isOpen) {
      this.popover().close();
    }
  }

  dismiss(): void {
    this.close();
    this.dismissed.emit();
  }

  onClosed(): void {
    if (!this.isOpen) return;

    this.isOpen = false;
    this.cdr.markForCheck();
    this.closed.emit();
  }
}
