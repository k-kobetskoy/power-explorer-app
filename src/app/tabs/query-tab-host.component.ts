import { ChangeDetectionStrategy, Component, DestroyRef, EnvironmentInjector, OnInit, ViewChild, ViewContainerRef, inject } from '@angular/core';
import { FIRST_SESSION_ID } from '../../../shared/sessions';
import { QueryTabs } from './query-tabs';

/** The route of the query builder. It opens one tab: there is no way to open a second one yet. */
@Component({
  selector: 'app-query-tab-host',
  template: '<ng-container #outlet />',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class QueryTabHostComponent implements OnInit {
  @ViewChild('outlet', { read: ViewContainerRef, static: true }) private readonly outlet: ViewContainerRef;

  private readonly injector = inject(EnvironmentInjector);
  private readonly destroyRef = inject(DestroyRef);

  ngOnInit(): void {
    const tabs = new QueryTabs(this.outlet, this.injector);
    this.destroyRef.onDestroy(() => tabs.closeAll());
    tabs.open(FIRST_SESSION_ID);
  }
}
