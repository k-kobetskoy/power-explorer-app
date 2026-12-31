import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { BrnDialogRef, injectBrnDialogContext } from '@spartan-ng/brain/dialog';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { HlmDialogImports } from '@spartan-ng/helm/dialog';
import { ANY_ENVIRONMENT } from './saved-query-list';
import { ConflictChoice, ImportedQuery } from './saved-query-transfer';

export interface ImportConflictsContext {
  /** How many queries the file has, and how many of them are new and saved already */
  total: number;
  added: number;
  same: number;
  conflicts: ImportedQuery[];
  /** The name `Keep both` gives to the first of the conflicts */
  keptName: string;
}

/** One answer for all the names of the file that are taken. Closes with nothing to import nothing. */
@Component({
  selector: 'app-import-conflicts-dialog',
  template: `
    <div class="pr-8">
      <h2 hlmDialogTitle>{{ title }}</h2>
    </div>
    <p class="summary">{{ summary }}</p>
    <ul>
      @for (row of rows; track $index) {
        <li [title]="row">{{ row }}</li>
      }
    </ul>
    <p class="note">Keep both adds the ones from the file as “{{ context.keptName }}”.</p>
    <div class="buttons">
      <button hlmBtn variant="ghost" size="sm" type="button" (click)="close()">Cancel import</button>
      <span class="spacer"></span>
      <button hlmBtn variant="outline" size="sm" type="button" (click)="close('skip')">Skip</button>
      <button hlmBtn variant="outline" size="sm" type="button" (click)="close('replace')">Replace</button>
      <button hlmBtn size="sm" type="button" data-autofocus (click)="close('keep')">Keep both</button>
    </div>
  `,
  styles: `
    :host { display: flex; flex-direction: column; gap: 12px; min-width: 0; padding: 20px; }
    p { margin: 0; }
    ul {
      max-height: calc(6 * 32px);
      margin: 0;
      padding: 0;
      overflow-y: auto;
      border: 1px solid var(--border);
      border-radius: 6px;
      list-style: none;
    }
    li { height: 32px; padding: 0 12px; overflow: hidden; line-height: 32px; text-overflow: ellipsis; white-space: nowrap; }
    .note { color: var(--muted-foreground); font-size: 12px; overflow-wrap: anywhere; }
    .buttons { display: flex; flex-wrap: wrap; gap: 8px; }
    .spacer { flex: 1 1 auto; }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [HlmButtonImports, HlmDialogImports]
})
export class ImportConflictsDialogComponent {
  private readonly dialogRef = inject<BrnDialogRef<ConflictChoice>>(BrnDialogRef);

  readonly context = injectBrnDialogContext<ImportConflictsContext>();
  readonly title = this.context.conflicts.length === 1
    ? '1 name is already taken'
    : `${this.context.conflicts.length} names are already taken`;
  readonly summary = summaryOf(this.context);
  readonly rows = this.context.conflicts.map(({ environment, folder, name }) =>
    [environment?.name ?? ANY_ENVIRONMENT, folder, name].filter(Boolean).join(' / '));

  close(choice?: ConflictChoice): void {
    this.dialogRef.close(choice);
  }
}

function summaryOf({ total, added, same, conflicts }: ImportConflictsContext): string {
  const file = `The file has ${total} ${total === 1 ? 'query' : 'queries'}: ${added} ${added === 1 ? 'is' : 'are'} new, `
    + `${same} ${same === 1 ? 'is' : 'are'} already here.`;
  const rest = conflicts.length === 1 ? 'This one has' : `These ${conflicts.length} have`;
  return `${file} ${rest} the same name as a saved query but another text:`;
}
