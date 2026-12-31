import { NEVER, Observable, distinctUntilChanged, of, switchMap } from 'rxjs';
import { MetadataSource } from '../control-panel/query-forms/helpers/entity-metadata';
import { ListFilterState } from '../models/list-filter';
import { ListFilterService } from '../services/list-filter.service';

/** Gives `validEntityMetadata$` and `columnOwnerMetadata$` the name itself, null while there is no valid one. */
export const TABLE_NAME: MetadataSource<string | null> = { load: name => of(name), empty: null, retryOn$: NEVER };

/** The filter of a column list: it follows the table the columns are read from. */
export function columnsFilter$(listFilter: ListFilterService, table$: Observable<string | null>): Observable<ListFilterState> {
  return table$.pipe(distinctUntilChanged(), switchMap(table => listFilter.columns$(table)));
}
