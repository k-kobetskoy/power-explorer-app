import { Observable } from 'rxjs';
import type { SharedLink } from '../../../shared/share-link';

/** The share links that are opened outside the app, on the site or in the system, and are meant for it */
export abstract class SharedLinks {
  /** Subscribe only once the app can open a query: that takes the links that wait, and they count as opened */
  abstract readonly links$: Observable<SharedLink>;
}
