import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { BrnDialogRef, injectBrnDialogContext } from '@spartan-ng/brain/dialog';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { HlmDialogImports } from '@spartan-ng/helm/dialog';

export type ChangedQueryChoice = 'save-as' | 'replace';

/** The question when the stored query changed after this tab read it. Esc and Cancel change nothing. */
@Component({
  selector: 'app-changed-query-dialog',
  template: `
    <div hlmDialogHeader>
      <h2 hlmDialogTitle>“{{ name }}” was changed since you opened it</h2>
      <p hlmDialogDescription>Replace it with the query of this tab, or save this query as a new one.</p>
    </div>
    <div hlmDialogFooter>
      <button hlmBtn variant="ghost" type="button" data-autofocus (click)="close()">Cancel</button>
      <button hlmBtn variant="outline" type="button" (click)="close('save-as')">Save as…</button>
      <button hlmBtn type="button" (click)="close('replace')">Replace</button>
    </div>
  `,
  styles: ':host { display: grid; gap: 1.5rem; } h2 { overflow-wrap: anywhere; }',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [HlmButtonImports, HlmDialogImports]
})
export class ChangedQueryDialogComponent {
  private readonly dialogRef = inject<BrnDialogRef<ChangedQueryChoice>>(BrnDialogRef);

  readonly name = injectBrnDialogContext<{ name: string }>().name;

  close(choice?: ChangedQueryChoice): void {
    this.dialogRef.close(choice);
  }
}
