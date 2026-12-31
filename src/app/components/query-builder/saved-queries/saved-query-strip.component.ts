import { AsyncPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideBookmark, lucideDatabase } from '@ng-icons/lucide';
import { SavedQueriesService } from './saved-queries.service';

/** The row above the query text that names the saved query of the tab. Nothing while the tab has none. */
@Component({
  selector: 'app-saved-query-strip',
  imports: [AsyncPipe, NgIcon],
  providers: [provideIcons({ lucideBookmark, lucideDatabase })],
  templateUrl: './saved-query-strip.component.html',
  styleUrls: ['./saved-query-strip.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class SavedQueryStripComponent {
  readonly status$ = inject(SavedQueriesService).status$;
}
