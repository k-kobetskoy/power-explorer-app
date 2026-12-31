import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { HlmSpinner } from '@spartan-ng/helm/spinner';
import { ListFilterEmptyPipe } from '../../../list-filter/list-filter-empty.pipe';
import { ListFilterView } from '../../../models/list-filter';
import { EmptyListReason } from '../helpers/empty-list-reason';

/** The text of an entity list that has no options, inside its `hlm-autocomplete-empty`. */
@Component({
  selector: 'app-empty-entities',
  imports: [HlmSpinner, ListFilterEmptyPipe],
  template: `
    @switch (reason()) {
      @case ('no-environment') { Connect to an environment to load the entities. }
      @case ('sign-in') { Sign in to load the entities. }
      @case ('loading') {
        <span class="flex items-center justify-center gap-2"><hlm-spinner /> Loading the entities…</span>
      }
      @case ('load-failed') { Could not load the entities. Use Reload metadata in the menu of the tab to try again. }
      @default {
        @if (filter() | listFilterEmpty: 'entity'; as filtered) { {{ filtered }} } @else { No entity matches "{{ search() }}". }
      }
    }`,
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class EmptyEntitiesComponent {
  readonly reason = input<EmptyListReason | null>('no-match');
  readonly search = input<string | null>('');
  /** The filter of the list, when it can be the reason that nothing is left. */
  readonly filter = input<ListFilterView | null | undefined>(null);
}
