import { AsyncPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, ElementRef, afterNextRender, inject } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { BrnDialogRef, injectBrnDialogContext } from '@spartan-ng/brain/dialog';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { HlmDialogImports } from '@spartan-ng/helm/dialog';
import { HlmInputGroupImports } from '@spartan-ng/helm/input-group';
import { BehaviorSubject, combineLatest, map, startWith } from 'rxjs';
import { FloatFieldComponent } from '../../shared/float-field/float-field.component';
import { MAX_NAME_LENGTH, isFolderTaken } from './saved-query';
import { FolderScope } from './saved-query-list';
import { FolderTakenError, SavedQueryStorage } from './saved-query-storage';

const count = (queries: number) => `${queries} ${queries === 1 ? 'query' : 'queries'}`;

/** Asks before the queries of a folder are deleted. Closes with true to delete them. */
@Component({
  selector: 'app-delete-folder-dialog',
  template: `
    <div hlmDialogHeader>
      <h2 hlmDialogTitle>Delete “{{ scope.folder }}” and its {{ queries }}?</h2>
      @for (note of notes; track note) {
        <p hlmDialogDescription>{{ note }}</p>
      }
    </div>
    <div hlmDialogFooter>
      <button hlmBtn variant="ghost" type="button" data-autofocus (click)="close()">Cancel</button>
      <button hlmBtn variant="destructive" type="button" (click)="close(true)">Delete {{ queries }}</button>
    </div>
  `,
  styles: ':host { display: grid; gap: 1.5rem; } h2 { overflow-wrap: anywhere; }',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [HlmButtonImports, HlmDialogImports]
})
export class DeleteFolderDialogComponent {
  private readonly dialogRef = inject<BrnDialogRef<boolean>>(BrnDialogRef);

  readonly scope = injectBrnDialogContext<{ scope: FolderScope }>().scope;
  readonly queries = count(this.scope.members.length);
  readonly notes = deleteNotes(this.scope);

  close(remove?: boolean): void {
    this.dialogRef.close(remove);
  }
}

function deleteNotes({ folder, everywhere, hidden, elsewhere }: FolderScope): string[] {
  return [
    everywhere && `${everywhere} of them ${everywhere === 1 ? 'is' : 'are'} shown in every environment and will be gone there too.`,
    hidden && `${hidden} of them ${hidden === 1 ? 'does' : 'do'} not match the search.`,
    elsewhere && `“${folder}” of other environments stays.`
  ].filter(Boolean) as string[];
}

/** Renames the folder of the queries in the scope */
@Component({
  selector: 'app-rename-folder-dialog',
  imports: [AsyncPipe, ReactiveFormsModule, HlmButtonImports, HlmDialogImports, HlmInputGroupImports, FloatFieldComponent],
  template: `
    @let model = model$ | async;
    <form (submit)="$event.preventDefault(); submit()">
      <div class="pr-8">
        <h2 hlmDialogTitle>Rename folder “{{ scope.folder }}”</h2>
      </div>
      <div>
        <app-float-field label="Name" for="rename-folder-name">
          <div hlmInputGroup>
            <input hlmInputGroupInput id="rename-folder-name" [formControl]="name" [attr.maxlength]="maxLength" autocomplete="off" spellcheck="false" />
          </div>
        </app-float-field>
        @if (model?.error; as error) {
          <p class="error" role="alert">{{ error }}</p>
        }
        @for (note of notes; track note) {
          <p class="note">{{ note }}</p>
        }
      </div>
      <div hlmDialogFooter>
        <button hlmBtn variant="ghost" size="sm" type="button" (click)="cancel()">Cancel</button>
        <button hlmBtn size="sm" type="submit" [disabled]="!model?.canSubmit">Rename</button>
      </div>
    </form>
  `,
  styles: `
    :host { display: block; min-width: 0; }
    form { display: flex; flex-direction: column; gap: 12px; padding: 20px; }
    h2 { overflow-wrap: anywhere; }
    .error, .note { margin: 4px 0 0; font-size: 12px; overflow-wrap: anywhere; }
    .error { color: var(--destructive); }
    .note { color: var(--muted-foreground); }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class RenameFolderDialogComponent {
  private readonly dialogRef = inject<BrnDialogRef<boolean>>(BrnDialogRef);
  private readonly storage = inject(SavedQueryStorage);
  private readonly host: HTMLElement = inject(ElementRef).nativeElement;

  readonly scope = injectBrnDialogContext<{ scope: FolderScope }>().scope;
  readonly maxLength = MAX_NAME_LENGTH;
  readonly name = new FormControl(this.scope.folder, { nonNullable: true });
  readonly notes = renameNotes(this.scope);
  private readonly memberIds = this.scope.members.map(query => query.id);
  private readonly failed$ = new BehaviorSubject(false);
  readonly model$ = combineLatest([
    this.storage.watch(),
    this.name.valueChanges.pipe(startWith(null)),
    this.failed$
  ]).pipe(map(([queries, , failed]) => {
    const folder = this.folder;
    const taken = !!folder && isFolderTaken(queries ?? [], this.memberIds, folder, this.scope.environments);
    const failure = failed ? 'The folder could not be renamed.' : null;
    return {
      error: taken ? `There is already a folder “${folder}”.` : failure,
      canSubmit: !!folder && !!queries && !taken
    };
  }));

  constructor() {
    afterNextRender(() => this.host.querySelector('input')?.select());
  }

  private get folder(): string {
    return this.name.value.trim().slice(0, MAX_NAME_LENGTH);
  }

  cancel(): void {
    this.dialogRef.close();
  }

  async submit(): Promise<void> {
    const folder = this.folder;
    if (!folder) return;
    this.failed$.next(false);

    try {
      await this.storage.renameFolder(this.memberIds, folder, this.scope.environments);
      this.dialogRef.close(true);
    } catch (error) {
      // A name that another tab took meanwhile shows with the next reading of the list
      if (!(error instanceof FolderTakenError)) this.failed$.next(true);
    }
  }
}

function renameNotes({ folder, everywhere, elsewhere }: FolderScope): string[] {
  return [
    everywhere && `${everywhere} of these queries ${everywhere === 1 ? 'is' : 'are'} shown in every environment.`,
    elsewhere && `“${folder}” of other environments keeps its name.`
  ].filter(Boolean) as string[];
}
