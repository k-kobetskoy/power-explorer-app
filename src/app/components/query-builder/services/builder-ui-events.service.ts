import { Injectable } from '@angular/core';
import { Subject } from 'rxjs';

/** Where the form puts the focus: its first field, its first empty text field (a new node), or the field with this id. */
export type FormFocusTarget = 'first' | 'first-empty' | { id: string };

/** Requests from a command to a pane: the commands do not know the components that act on them. */
@Injectable({ providedIn: 'root' })
export class BuilderUiEventsService {
  private readonly formFocus = new Subject<FormFocusTarget>();
  private readonly rowMenu = new Subject<void>();

  /** The form of the selected node should put the focus on a field. */
  readonly formFocus$ = this.formFocus.asObservable();

  /** The menu of the selected row should open. */
  readonly rowMenu$ = this.rowMenu.asObservable();

  requestFormFocus(target: FormFocusTarget = 'first'): void {
    this.formFocus.next(target);
  }

  requestRowMenu(): void {
    this.rowMenu.next();
  }
}
