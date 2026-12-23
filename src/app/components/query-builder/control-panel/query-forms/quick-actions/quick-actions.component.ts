import { Component, OnInit, ChangeDetectionStrategy, inject, input } from '@angular/core';
import { AsyncPipe } from '@angular/common';
import { Observable, distinctUntilChanged, filter, map } from 'rxjs';
import { ReactiveFormsModule } from '@angular/forms';

import { HlmButtonImports } from '@spartan-ng/helm/button';
import { NgIcon } from '@ng-icons/core';
import { NodeActionsComponent } from '../node-actions/node-actions.component';
import { BuilderCommandsService } from '../../../services/builder-commands.service';
import { indexOf } from '../../../core/tree-index';
import { QueryStore } from '../../../store/query-store';
import { addActionsOf } from '../helpers/node-actions';

interface Toolbar {
  readonly add: string[];
  /** The fetch root cannot be copied or deleted. */
  readonly hasNodeActions: boolean;
}

@Component({
    imports: [
        AsyncPipe,
        NgIcon,
        HlmButtonImports,
        NodeActionsComponent,
        ReactiveFormsModule
    ],
    selector: 'app-quick-actions',
    templateUrl: './quick-actions.component.html',
    styleUrls: ['./quick-actions.component.css'],
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class QuickActionsComponent implements OnInit {
  private commands = inject(BuilderCommandsService);
  private store = inject(QueryStore);

  readonly nodeId = input.required<string>();

  toolbar$: Observable<Toolbar>;

  // The actions depend on the operator of a condition, the type of a link and the entity of the fetch
  ngOnInit() {
    const id = this.nodeId();
    this.toolbar$ = this.store.state$.pipe(
      map(state => indexOf(state.tree)),
      filter(index => index.byId.has(id)),
      map(index => ({ add: addActionsOf(index, id), hasNodeActions: index.byId.get(id)!.tag !== 'fetch' })),
      distinctUntilChanged((a, b) => a.add.join() === b.add.join())
    );
  }

  addNode(nodeName: string) {
    this.commands.addNode(nodeName);
  }

  deleteNode() {
    this.commands.remove(this.nodeId());
  }
}
