import { ChangeDetectionStrategy, Component, ElementRef, inject, input, output } from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideX } from '@ng-icons/lucide';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { HlmTooltipImports } from '@spartan-ng/helm/tooltip';

/** A value to show as a chip. `id` tells the chips apart: equal values are different chips. */
export interface ValueChip {
  id: unknown;
  text: string;
  /** Shown after the text in a muted color, as the code of an option. */
  code?: string;
}

/** A removal that the user asked for. The chip is still in the list: the owner of the list removes it. */
export interface ChipRemoval {
  id: unknown;
  /** The chip took the focus before: the focus has to land on another chip. */
  viaKeyboard: boolean;
  /** The remove button that takes the focus after this chip: the next one, or the one before it. Null when there is none. */
  focusNext: HTMLElement | null;
}

/** More chips than this show only `COLLAPSED_COUNT` of them until the user asks for all. */
export const CHIPS_LIMIT = 30;
export const COLLAPSED_COUNT = 24;

/** The chips of a list of values, each with a remove button. The buttons are one stop of Tab, the arrow keys move between them. */
@Component({
  selector: 'app-value-chips',
  imports: [NgIcon, HlmButtonImports, HlmTooltipImports],
  providers: [provideIcons({ lucideX })],
  templateUrl: './value-chips.component.html',
  styleUrls: ['./value-chips.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class ValueChipsComponent {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  readonly chips = input.required<ValueChip[]>();
  readonly removed = output<ChipRemoval>();

  expanded = false;

  private focusedId: unknown = undefined;
  private readonly truncated = new Set<unknown>();

  collapsible(): boolean {
    return this.chips().length > CHIPS_LIMIT;
  }

  visibleChips(): ValueChip[] {
    return this.collapsible() && !this.expanded ? this.chips().slice(0, COLLAPSED_COUNT) : this.chips();
  }

  /** The one remove button that Tab reaches: the one that had the focus, else the first. */
  isTabStop(chip: ValueChip, index: number): boolean {
    const visible = this.visibleChips();
    const focusedIndex = visible.findIndex(other => other.id === this.focusedId);
    return index === (focusedIndex < 0 ? 0 : focusedIndex);
  }

  isTruncated(chip: ValueChip): boolean {
    return this.truncated.has(chip.id);
  }

  /** A tooltip with the whole text is needed only when the text is cut off. */
  measure(chip: ValueChip, item: HTMLElement): void {
    const text = item.querySelector<HTMLElement>('.chip-text');
    if (text && text.scrollWidth > text.clientWidth) {
      this.truncated.add(chip.id);
    } else {
      this.truncated.delete(chip.id);
    }
  }

  label(chip: ValueChip): string {
    return chip.text === '' ? 'Remove empty value' : `Remove ${chip.text}`;
  }

  onFocus(chip: ValueChip): void {
    this.focusedId = chip.id;
  }

  onRemoveClick(event: MouseEvent, chip: ValueChip, button: HTMLElement): void {
    // A click made with Enter or Space has no position; a mouse click on a button that holds the focus counts as keyboard too
    this.remove(chip, button, event.detail === 0 || document.activeElement === button);
  }

  onKeydown(event: KeyboardEvent, chip: ValueChip, index: number, button: HTMLElement): void {
    const buttons = this.buttons();
    const last = buttons.length - 1;
    const moves: Record<string, number> = { ArrowRight: index + 1, ArrowDown: index + 1, ArrowLeft: index - 1, ArrowUp: index - 1, Home: 0, End: last };

    if (event.key in moves) {
      event.preventDefault();
      buttons[Math.min(Math.max(moves[event.key], 0), last)]?.focus();
    } else if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault();
      this.remove(chip, button, true);
    }
  }

  private remove(chip: ValueChip, button: HTMLElement, viaKeyboard: boolean): void {
    const buttons = this.buttons();
    const index = buttons.indexOf(button);
    this.removed.emit({ id: chip.id, viaKeyboard, focusNext: buttons[index + 1] ?? buttons[index - 1] ?? null });
  }

  private buttons(): HTMLElement[] {
    return Array.from(this.host.querySelectorAll<HTMLElement>('.chip-remove'));
  }
}
