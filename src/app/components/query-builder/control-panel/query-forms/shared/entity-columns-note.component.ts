import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { STATUS_ICONS } from '../../../../shared/status-icons';
import { EntityColumnsNote, entityColumnsNoteText } from '../helpers/entity-columns-note';

/** The id the field of the entity points to with `aria-describedby` while the note is there. */
export const ENTITY_COLUMNS_NOTE_ID = 'entity-columns-note';

/**
 * Says how many nodes under an entity use columns it does not have, right under the entity field. The host is always
 * in the DOM, so the screen reader hears the note when it appears or when the number changes.
 */
@Component({
  selector: 'app-entity-columns-note',
  imports: [NgIcon],
  providers: [provideIcons({ ...STATUS_ICONS })],
  host: { 'aria-live': 'polite', 'aria-atomic': 'true' },
  template: `
    @if (note(); as note) {
      <p [id]="id" class="flex items-start gap-1 text-xs text-foreground">
        <ng-icon name="peIconWarning" class="icon-warning mt-px shrink-0 text-sm" aria-hidden="true" />
        <span class="min-w-0 [overflow-wrap:anywhere]">{{ text(note) }}</span>
      </p>
    }`,
  styles: [':host { display: contents; }'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class EntityColumnsNoteComponent {
  readonly note = input<EntityColumnsNote | null>(null);
  protected readonly id = ENTITY_COLUMNS_NOTE_ID;
  protected readonly text = entityColumnsNoteText;
}
