import { AsyncPipe } from '@angular/common';
import {
  ChangeDetectionStrategy, Component, DestroyRef, ElementRef, ViewChild, afterNextRender, inject
} from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { BrnAutocompleteSearch } from '@spartan-ng/brain/autocomplete';
import { BrnDialogRef, injectBrnDialogContext } from '@spartan-ng/brain/dialog';
import { HlmAutocompleteImports } from '@spartan-ng/helm/autocomplete';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { HlmDialogImports } from '@spartan-ng/helm/dialog';
import { HlmInputGroupImports } from '@spartan-ng/helm/input-group';
import { HlmSelectImports } from '@spartan-ng/helm/select';
import { BehaviorSubject, Observable, combineLatest, map, startWith, tap } from 'rxjs';
import { FileService, safeFileName } from 'src/app/services/file.service';
import { FloatFieldComponent } from '../../shared/float-field/float-field.component';
import { AutocompleteFieldDirective } from '../control-panel/query-forms/helpers/autocomplete-field.directive';
import { highlightedOption } from '../control-panel/query-forms/helpers/entity-name';
import { listSearch$ } from '../control-panel/query-forms/helpers/suggestions';
import {
  MAX_NAME_LENGTH, SavedEnvironment, SavedQuery, environmentKey, findNameHolder, sameEnvironment, sameText
} from './saved-query';
import { ANY_ENVIRONMENT } from './saved-query-list';
import { NameTakenError, QueryGoneError, SavedQueryStorage, StorageFullError } from './saved-query-storage';

export interface SaveQueryContext {
  title: 'Save query' | 'Save as' | 'Rename or move';
  /** Where a new query is saved. A moved one can go elsewhere */
  environment: SavedEnvironment | null;
  folder: string;
  name: string;
  /** The text of a new query */
  xml: string;
  /** The query to rename or move. No text is saved then */
  moving?: SavedQuery;
  /** Where the moved query can go, besides `Any environment` */
  environments?: SavedEnvironment[];
}

interface EnvironmentOption {
  key: string;
  environment: SavedEnvironment | null;
  label: string;
}

interface SaveModel {
  /** The query that has the typed name already */
  holder: SavedQuery | undefined;
  takenText: string | null;
  folders: string[];
  canSubmit: boolean;
}

const NO_ENVIRONMENT = 'any';
const NAME_ID = 'save-query-name';
const FOLDER_ID = 'save-query-folder';

/** Asks where to keep a query, and keeps it there. Closes with the stored query. */
@Component({
  selector: 'app-save-query-dialog',
  imports: [
    AsyncPipe,
    ReactiveFormsModule,
    HlmAutocompleteImports,
    HlmButtonImports,
    HlmDialogImports,
    HlmInputGroupImports,
    HlmSelectImports,
    FloatFieldComponent,
    AutocompleteFieldDirective
  ],
  templateUrl: './save-query-dialog.component.html',
  styleUrls: ['./save-query-dialog.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class SaveQueryDialogComponent {
  private readonly dialogRef = inject<BrnDialogRef<SavedQuery>>(BrnDialogRef);
  private readonly context = injectBrnDialogContext<SaveQueryContext>();
  private readonly storage = inject(SavedQueryStorage);
  private readonly files = inject(FileService);
  private readonly host: HTMLElement = inject(ElementRef).nativeElement;

  @ViewChild(BrnAutocompleteSearch) private readonly folderList?: BrnAutocompleteSearch<string>;
  @ViewChild(AutocompleteFieldDirective) private readonly folderField?: AutocompleteFieldDirective;

  readonly title = this.context.title;
  readonly moving = this.context.moving;
  readonly maxLength = MAX_NAME_LENGTH;
  readonly nameId = NAME_ID;
  readonly folderId = FOLDER_ID;
  readonly scopeText = this.context.environment
    ? `Saved for ${this.context.environment.name}.`
    : 'Shown in every environment.';
  readonly environmentOptions: EnvironmentOption[] = [
    ...(this.context.environments ?? []).map(environment =>
      ({ key: environmentKey(environment), environment, label: environment.name })),
    { key: NO_ENVIRONMENT, environment: null, label: ANY_ENVIRONMENT }
  ];
  readonly environmentLabel = (key: string) => this.environmentOptions.find(option => option.key === key)?.label ?? '';

  readonly form = new FormGroup({
    name: new FormControl(this.context.name, { nonNullable: true }),
    folder: new FormControl(this.context.folder, { nonNullable: true }),
    environment: new FormControl(environmentKey(this.context.environment) || NO_ENVIRONMENT, { nonNullable: true })
  });

  private busy = false;
  /** Why the last try did not save */
  readonly failure$ = new BehaviorSubject<'full' | 'gone' | 'other' | null>(null);
  readonly model$: Observable<SaveModel>;
  private model: SaveModel | null = null;

  constructor() {
    this.model$ = combineLatest([
      this.storage.watch(),
      listSearch$(this.form.controls.folder),
      this.form.valueChanges.pipe(startWith(null))
    ]).pipe(
      map(([queries, search]) => this.toModel(queries ?? [], search.typing ? search.text : '')),
      tap(model => this.model = model));

    afterNextRender(() => {
      const name = this.host.querySelector<HTMLInputElement>(`#${NAME_ID}`);
      name?.focus();
      name?.select();
    });
    this.host.addEventListener('keydown', this.onFieldKey, true);
    inject(DestroyRef).onDestroy(() => this.host.removeEventListener('keydown', this.onFieldKey, true));
  }

  cancel(): void {
    this.dialogRef.close();
  }

  saveToFile(): void {
    const name = safeFileName(this.form.controls.name.value.trim(), 'query');
    this.files.save(`${name}.xml`, this.context.xml, 'application/xml');
  }

  async submit(): Promise<void> {
    const model = this.model;
    if (!model?.canSubmit || this.busy) return;
    this.busy = true;
    this.failure$.next(null);

    const place = this.place();
    try {
      const saved = this.moving
        ? await this.storage.place(this.moving.id, place)
        : await this.storage.create({ ...place, xml: this.context.xml }, model.holder?.id);
      this.dialogRef.close(saved);
    } catch (error) {
      this.busy = false;
      // A name that another tab took meanwhile shows with the next reading of the list
      if (error instanceof NameTakenError) return;
      this.failure$.next(error instanceof StorageFullError ? 'full' : error instanceof QueryGoneError ? 'gone' : 'other');
    }
  }

  private place() {
    const { name, folder, environment } = this.form.getRawValue();
    return {
      name: name.trim().slice(0, MAX_NAME_LENGTH),
      folder: folder.trim().slice(0, MAX_NAME_LENGTH),
      environment: this.moving
        ? this.environmentOptions.find(option => option.key === environment)?.environment ?? null
        : this.context.environment
    };
  }

  private toModel(queries: SavedQuery[], folderSearch: string): SaveModel {
    const place = this.place();
    const holder = place.name ? findNameHolder(queries, place, this.moving?.id) : undefined;
    const where = holder && (holder.folder ? `is already in ${holder.folder}` : 'is already saved');
    const action = this.moving ? 'Change the name.' : 'Replace it, or change the name.';

    return {
      holder,
      takenText: holder ? `“${holder.name}” ${where}. ${action}` : null,
      folders: foldersFor(queries, place.environment)
        .filter(folder => folder.toLocaleLowerCase().includes(folderSearch.trim().toLocaleLowerCase())),
      canSubmit: !!place.name && !(this.moving && holder)
    };
  }

  // Capture phase, so before the autocomplete and before the form sends itself
  private readonly onFieldKey = (event: KeyboardEvent) => {
    const target = event.target as Element;
    const folderInput = target.closest('hlm-autocomplete-search')?.querySelector('input');
    const expanded = folderInput?.getAttribute('aria-expanded') === 'true';

    if (event.key === 'Escape' && folderInput) {
      // The first press closes the list, the next one the dialog
      event.stopPropagation();
      event.preventDefault();
      if (expanded) {
        this.folderList?.close();
      } else {
        this.dialogRef.close();
      }
    } else if (event.key === 'Enter' && target instanceof HTMLInputElement) {
      event.preventDefault();
      // Keys moved the highlight: Enter takes that folder. Otherwise the typed text is the folder
      if (folderInput && expanded && !this.folderField?.keepTypedName(true)) {
        const highlighted = highlightedOption(folderInput, 'data-folder-option');
        if (highlighted !== null) {
          event.stopPropagation();
          this.form.controls.folder.setValue(highlighted);
          this.folderList?.close();
          return;
        }
      }
      this.enter();
    }
  };

  // Enter never replaces a query: it only goes to the button that does
  private enter(): void {
    if (this.model?.holder) {
      this.host.querySelector<HTMLElement>('[data-submit]')?.focus();
    } else {
      void this.submit();
    }
  }
}

/** The folders a query of the environment can join: its own, and those shown with them */
function foldersFor(queries: readonly SavedQuery[], environment: SavedEnvironment | null): string[] {
  const folders: string[] = [];
  for (const query of queries) {
    const shown = !query.environment || sameEnvironment(query.environment, environment);
    if (shown && query.folder && !folders.some(folder => sameText(folder, query.folder))) {
      folders.push(query.folder);
    }
  }
  return folders.sort((first, second) => first.localeCompare(second));
}
