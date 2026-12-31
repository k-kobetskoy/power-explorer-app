import { ChangeDetectionStrategy, Component, ViewEncapsulation, input } from '@angular/core';
import { LabelPart, NodeLabel } from '../core/node-label';

/** The label of a tree row. The tree and the preview of the setting "Names in the tree" show it. */
@Component({
  selector: 'app-node-label',
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['./node-label.component.css'],
  template: `
    @let parts = label().parts;
    @let named = label().named;
    <!-- A part that is styled needs the full text in a title, as the label can be cut. The entity of a column squeezes first, so that the column stays visible -->
    <p class="prevent-select" [class.tree-label-split]="parts[0].kind === 'owner'" [class.tree-label-named]="!!named"
      [attr.title]="named ? named.title : parts.length > 1 ? label().text : null">
      @for (part of parts; track $index) {
        <span [class]="classesOf(part)">{{part.text}}</span>
      }
    </p>`
})
export class NodeLabelComponent {
  readonly label = input.required<NodeLabel>();

  classesOf({ kind, text, shared }: LabelPart): string {
    const length = text.trim().length;
    switch (kind) {
      case 'owner': return length > 10 ? 'tree-label-owner tree-label-owner-long' : 'tree-label-owner';
      case 'rest': return 'tree-label-rest';
      case 'muted': return 'tree-label-muted';
      case 'name': return length > 8 ? 'label-name' : 'label-name label-name-short';
      case 'logical': return `tree-label-muted label-logical${length > 8 ? shared ? ' label-logical-shared' : ' label-logical-long' : ''}`;
      case 'mark': return 'tree-label-muted label-mark';
      case 'detail': return 'tree-label-muted label-detail';
      case 'value': return length > 12 ? 'label-value-long' : '';
      default: return '';
    }
  }
}
