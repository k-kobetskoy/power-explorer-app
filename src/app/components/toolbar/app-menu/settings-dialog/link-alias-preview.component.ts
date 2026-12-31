import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { LinkAliasMode, linkAliasFor } from '../../../query-builder/core/link-alias';

/** What a new link gets with each value of the setting "Alias of a new link". */
@Component({
  selector: 'app-link-alias-preview',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    <div class="grid grid-cols-[auto_1fr] gap-x-6 rounded-lg bg-[var(--panel)] px-3 py-2 text-xs/[18px]" role="img"
      [attr.aria-label]="description()">
      @for (row of rows(); track row.link) {
        <span class="text-muted-foreground">{{ row.link }}</span>
        <span [class]="row.alias ? 'font-mono' : 'text-muted-foreground'">{{ row.alias || 'no alias' }}</span>
      }
    </div>`
})
export class LinkAliasPreviewComponent {
  readonly mode = input.required<LinkAliasMode>();

  readonly rows = computed(() => {
    const mode = this.mode();
    const first = linkAliasFor('contact', mode, []);
    return [
      { link: 'contact', alias: first },
      { link: 'contact, second link', alias: linkAliasFor('contact', mode, [first]) },
      { link: 'new_project_task', alias: linkAliasFor('new_project_task', mode, []) }
    ];
  });

  readonly description = computed(() =>
    `Example: ${this.rows().map(row => `${row.link}: ${row.alias || 'no alias'}`).join('; ')}`);
}
