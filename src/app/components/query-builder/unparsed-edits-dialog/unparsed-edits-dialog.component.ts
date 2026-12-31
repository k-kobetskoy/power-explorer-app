import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { BrnDialogRef, injectBrnDialogContext } from '@spartan-ng/brain/dialog';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { HlmDialogImports } from '@spartan-ng/helm/dialog';
import type { UnparsedEditsChoice, UnparsedEditsReason } from '../services/unparsed-edits.service';

export interface UnparsedEditsDialogData {
  reason: UnparsedEditsReason;
}

const TEXTS: Record<UnparsedEditsReason, { title: string; message: string; discard: string; parse: string }> = {
  execute: {
    title: 'Run the edited XML?',
    message: 'The XML editor has edits that are not in the query tree. Parse them to run the edited query, or discard them to run the query from the tree.',
    discard: 'Discard and execute',
    parse: 'Parse and execute'
  },
  change: {
    title: 'Unparsed XML edits',
    message: 'Changing the query now would replace your edits in the XML editor. Parse them into the tree and then make the change there, or discard them and continue.',
    discard: 'Discard edits',
    parse: 'Parse edits'
  }
};

/** The question when the editor holds text that is not in the query tree. Closes with the choice; Esc and a click outside are Cancel. */
@Component({
  selector: 'app-unparsed-edits-dialog',
  templateUrl: './unparsed-edits-dialog.component.html',
  styleUrls: ['./unparsed-edits-dialog.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [HlmButtonImports, HlmDialogImports]
})
export class UnparsedEditsDialogComponent {
  private readonly data = injectBrnDialogContext<UnparsedEditsDialogData>();

  private readonly dialogRef = inject<BrnDialogRef<UnparsedEditsChoice>>(BrnDialogRef);

  readonly texts = TEXTS[this.data.reason];

  choose(choice: UnparsedEditsChoice): void {
    this.dialogRef.close(choice);
  }
}
