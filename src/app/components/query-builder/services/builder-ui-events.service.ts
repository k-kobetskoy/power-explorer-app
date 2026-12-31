import { Injectable } from '@angular/core';
import { Subject } from 'rxjs';

/** Where the form puts the focus: its first field, its first empty text field (a new node), or the field with this id. */
export type FormFocusTarget = 'first' | 'first-empty' | { id: string };

export type MetadataRequestKind = 'open' | 'toggle';

/** Requests from a command to a pane: the commands do not know the components that act on them. */
@Injectable()
export class BuilderUiEventsService {
  private readonly formFocus = new Subject<FormFocusTarget>();
  private readonly rowMenu = new Subject<void>();
  private readonly metadata = new Subject<MetadataRequestKind>();

  /** The form of the selected node should put the focus on a field. */
  readonly formFocus$ = this.formFocus.asObservable();

  /** The menu of the selected row should open. */
  readonly rowMenu$ = this.rowMenu.asObservable();

  /** The metadata panel should open, or open and close. */
  readonly metadata$ = this.metadata.asObservable();

  requestMetadata(kind: MetadataRequestKind): void {
    this.metadata.next(kind);
  }

  requestFormFocus(target: FormFocusTarget = 'first'): void {
    this.formFocus.next(target);
  }

  requestRowMenu(): void {
    this.rowMenu.next();
  }
}
