import { Component, OnInit, input, ChangeDetectionStrategy, inject } from '@angular/core';
import { AsyncPipe } from '@angular/common';
import { Observable, distinctUntilChanged, filter, map } from 'rxjs';

import { HlmButtonImports } from '@spartan-ng/helm/button';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideEye, lucideEyeOff, lucideListPlus } from '@ng-icons/lucide';
import { BuilderCommandsService } from '../../../services/builder-commands.service';
import { HlmTooltip } from '@spartan-ng/helm/tooltip';
import { indexOf } from '../../../core/tree-index';
import { QueryStore } from '../../../store/query-store';
import { OwnActions, ownActionsOf } from '../helpers/node-actions';
@Component({
    selector: 'app-node-actions',
    imports: [
    AsyncPipe,
    HlmTooltip,
        NgIcon,
        HlmButtonImports,
    ],
    providers: [provideIcons({ lucideEye, lucideEyeOff, lucideListPlus })],
    templateUrl: './node-actions.component.html',
    changeDetection: ChangeDetectionStrategy.OnPush,
    styleUrls: ['./node-actions.component.css']
})
export class NodeActionsComponent implements OnInit {
  private commands = inject(BuilderCommandsService);
  private store = inject(QueryStore);

  readonly nodeId = input.required<string>();

  actions$: Observable<OwnActions>;

  // The buttons show the state of the node, which the tree row and the condition above it can change too
  ngOnInit() {
    const id = this.nodeId();
    this.actions$ = this.store.state$.pipe(
      map(state => indexOf(state.tree)),
      filter(index => index.byId.has(id)),
      map(index => ownActionsOf(index, id)),
      distinctUntilChanged((a, b) => a.off === b.off && a.canAddAnother === b.canAddAnother && a.parentId === b.parentId)
    );
  }

  toggleOff() {
    this.commands.toggleOff(this.nodeId());
  }

  // Adds an empty node of the same type, not a copy
  addSiblingNode({ label, parentId }: OwnActions) {
    this.commands.addNode(label, parentId);
  }


  removeNode() {
    this.commands.remove(this.nodeId());
  }
}
