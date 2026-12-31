import { Component, ChangeDetectionStrategy } from '@angular/core';
import { BrnDialogRef, injectBrnDialogContext } from '@spartan-ng/brain/dialog';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { HlmDialogImports } from '@spartan-ng/helm/dialog';
import { ErrorDialogData } from 'src/app/services/error-dialog.service';

@Component({
    selector: 'app-error-dialog',
    templateUrl: './error-dialog.component.html',
    styleUrls: ['./error-dialog.component.css'],
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [HlmButtonImports, HlmDialogImports]
})
export class ErrorDialogComponent {
  readonly data = injectBrnDialogContext<ErrorDialogData>();

  constructor(private dialogRef: BrnDialogRef<boolean>) {}

  close(): void {
    this.dialogRef.close();
  }

  /** The dialog closes with true when the action button is pressed. */
  confirm(): void {
    this.dialogRef.close(true);
  }
}
