import { ChangeDetectionStrategy, Component, ViewEncapsulation, input } from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideBox, lucideChevronDown, lucideDot, lucideFunnel, lucideLink2, lucideSettings2 } from '@ng-icons/lucide';
import { Metadata, NO_METADATA } from '../../../query-builder/core/metadata';
import { ModelNode, createNode } from '../../../query-builder/core/model-node';
import { NameMode } from '../../../query-builder/core/node-label';
import { labellerOf } from '../../../query-builder/core/tree-names';
import { NodeTag } from '../../../query-builder/models/node-types';
import { NodeLabelComponent } from '../../../query-builder/tree-panel/node-label.component';
import { NODE_ICONS, TreeRow, treeRowsOf } from '../../../query-builder/tree-panel/tree-rows';

/**
 * How the tree reads with each value of the setting "Names in the tree". A made-up query and made-up names, so that it
 * needs no environment and no open query.
 */
@Component({
  selector: 'app-tree-names-preview',
  imports: [NgIcon, NodeLabelComponent],
  providers: [provideIcons({ lucideBox, lucideChevronDown, lucideDot, lucideFunnel, lucideLink2, lucideSettings2 })],
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../../../query-builder/tree-panel/tree-row.css'],
  styles: ['app-tree-names-preview { display: block; pointer-events: none; user-select: none; }'],
  template: `
    @let rows = rowsOf[mode()];
    <div class="rounded-lg bg-[var(--panel)] p-2" role="img" [attr.aria-label]="descriptionOf(rows)">
      @for (row of rows; track row.node.id) {
        <div class="tree-row">
          @if (row.level > 1) {
            <span class="tree-indent" [style.width.px]="(row.level - 1) * 16"></span>
          }
          <div class="expand-slot">
            @if (row.expandable) {
              <ng-icon name="lucideChevronDown" size="16" class="expand-icon" />
            }
          </div>
          <ng-icon [name]="icons[row.node.tag]" size="16" class="type-icon" [class.attribute-icon]="row.node.tag === 'attribute'" />
          <app-node-label [label]="row.label" />
        </div>
      }
    </div>`
})
export class TreeNamesPreviewComponent {
  readonly mode = input.required<NameMode>();

  readonly icons = NODE_ICONS;
  readonly rowsOf: Record<NameMode, TreeRow[]> = previewRows();

  descriptionOf(rows: TreeRow[]): string {
    return `Preview: ${rows.map(row => row.label.text).join(', ')}`;
  }
}

function previewRows(): Record<NameMode, TreeRow[]> {
  const tree = previewQuery();
  const rows = (mode: NameMode): TreeRow[] =>
    // Without the fetch: it says nothing about names
    treeRowsOf({ tree, collapsedIds: new Set() }, labellerOf(tree, PREVIEW_METADATA, mode)).slice(1);

  return { logical: rows('logical'), display: rows('display'), both: rows('both') };
}

function previewQuery(): ModelNode {
  let last = 0;
  const node = (tag: NodeTag, attributes: Record<string, string> = {}, children: ModelNode[] = []): ModelNode =>
    createNode(`preview-${++last}`, tag, {
      attributes: Object.entries(attributes).map(([name, value]) => ({ name, value })),
      children
    });

  return node('fetch', {}, [
    node('entity', { name: 'account' }, [
      node('attribute', { name: 'name' }),
      node('attribute', { name: 'statecode' }),
      node('attribute', { name: 'new_status' }),
      node('link-entity', { name: 'contact', from: 'contactid', to: 'primarycontactid', 'link-type': 'outer', alias: 'c' }),
      node('filter', { type: 'and' }, [
        node('condition', { entityname: 'c', attribute: 'lastname', operator: 'like', value: 'Smith%' })
      ])
    ])
  ]);
}

const table = (logicalName: string, displayName: string) => ({ logicalName, displayName, entitySetName: `${logicalName}s` });
const column = (logicalName: string, displayName: string) => ({ logicalName, displayName, attributeType: 'String' });

const COLUMNS: Record<string, ReturnType<typeof column>[]> = {
  account: [column('name', 'Account Name'), column('statecode', 'Status'), column('new_status', 'Status')],
  contact: [column('lastname', 'Last Name')]
};
const TABLES = [table('account', 'Account'), table('contact', 'Contact')];

const PREVIEW_METADATA: Metadata = {
  ...NO_METADATA,
  entities: () => ({ state: 'loaded', data: TABLES }),
  columns: entityName => ({ state: 'loaded', data: COLUMNS[entityName] ?? [] })
};
