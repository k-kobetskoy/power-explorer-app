import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { HlmSpinner } from '@spartan-ng/helm/spinner';
import { EmptyListReason } from '../helpers/empty-list-reason';

/** The text of an entity list that has no options, inside its `hlm-autocomplete-empty`. */
@Component({
  selector: 'app-empty-entities',
  imports: [HlmSpinner],
  template: `
    @switch (reason()) {
      @case ('no-environment') { Connect to an environment to load the entities. }
      @case ('loading') {
        <span class="flex items-center justify-center gap-2"><hlm-spinner /> Loading the entities…</span>
      }
      @case ('load-failed') { Could not load the entities. Use Reload metadata at the top of the panel to try again. }
      @default { No entity matches "{{ search() }}". }
    }`,
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class EmptyEntitiesComponent {
  readonly reason = input<EmptyListReason | null>('no-match');
  readonly search = input<string | null>('');
}
