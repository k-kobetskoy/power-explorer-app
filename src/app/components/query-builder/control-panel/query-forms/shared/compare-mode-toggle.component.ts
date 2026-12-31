import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { HlmToggleGroupImports } from '@spartan-ng/helm/toggle-group';

export type CompareMode = 'value' | 'column';

/** The switch of a condition between a typed value and another column (`valueof`). Nothing is shown when the operator cannot compare columns. */
@Component({
  selector: 'app-compare-mode-toggle',
  imports: [ReactiveFormsModule, HlmToggleGroupImports],
  styles: [':host { display: block; } :host:empty { display: none; }'],
  template: `
    @if (available()) {
      <div class="flex items-center justify-end">
        <hlm-toggle-group size="sm" spacing="0.5" [nullable]="false" [formControl]="control()" aria-label="Compare with"
          class="bg-muted rounded-lg p-[3px]">
          <button hlmToggleGroupItem value="value"
            class="h-6 rounded-md border border-transparent px-2 text-xs text-muted-foreground hover:bg-transparent hover:text-foreground data-[state=on]:bg-background data-[state=on]:text-foreground data-[state=on]:shadow-sm dark:data-[state=on]:border-input dark:data-[state=on]:bg-input/30">Value</button>
          <button hlmToggleGroupItem value="column"
            class="h-6 rounded-md border border-transparent px-2 text-xs text-muted-foreground hover:bg-transparent hover:text-foreground data-[state=on]:bg-background data-[state=on]:text-foreground data-[state=on]:shadow-sm dark:data-[state=on]:border-input dark:data-[state=on]:bg-input/30">Column</button>
        </hlm-toggle-group>
      </div>
    }`,
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class CompareModeToggleComponent {
  readonly control = input.required<FormControl<CompareMode>>();
  /** The operator and the column type let the condition compare with a column. */
  readonly available = input(false);
}
