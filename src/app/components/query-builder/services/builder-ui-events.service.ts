import { Injectable } from '@angular/core';
import { Subject } from 'rxjs';

/** Requests from a command to a pane: the commands do not know the components that act on them. */
@Injectable({ providedIn: 'root' })
export class BuilderUiEventsService {
  private readonly formFocus = new Subject<void>();
  private readonly rowMenu = new Subject<void>();

  /** The form of the selected node should put the focus on its first field. */
  readonly formFocus$ = this.formFocus.asObservable();

  /** The menu of the selected row should open. */
  readonly rowMenu$ = this.rowMenu.asObservable();

  requestFormFocus(): void {
    this.formFocus.next();
  }

  requestRowMenu(): void {
    this.rowMenu.next();
  }
}
