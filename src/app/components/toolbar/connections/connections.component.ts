import { Component, OnInit, ChangeDetectionStrategy } from '@angular/core';
import { HlmDialogService } from '@spartan-ng/helm/dialog';
import { Observable, combineLatest, map } from 'rxjs';
import { EnvironmentModel } from 'src/app/models/environment-model';
import { CommonModule } from '@angular/common';
import { ConnectionsDesktopComponent } from './connections-desktop/connections-desktop.component';
import { SessionStore } from 'src/app/services/session-store';
import { NgIcon } from '@ng-icons/core';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { HlmTooltip } from '@spartan-ng/helm/tooltip';
import { CacheStorageService } from 'src/app/services/data-sorage/cache-storage.service';
@Component({
    imports: [
        NgIcon,
        HlmButtonImports,
        HlmTooltip,
        CommonModule
    ],
    selector: 'app-connections',
    templateUrl: './connections.component.html',
    changeDetection: ChangeDetectionStrategy.OnPush,
    styleUrls: ['./connections.component.css']
})
export class ConnectionsComponent implements OnInit {

  activeEnvironment$: Observable<EnvironmentModel | null>
  reloading$: Observable<boolean>
  canReload$: Observable<boolean>

  constructor(
    private dialog: HlmDialogService,
    private session: SessionStore,
    private cacheStorage: CacheStorageService
  ) { }

  ngOnInit() {   
    this.activeEnvironment$ = this.session.environment$;
    this.reloading$ = this.cacheStorage.pending$.pipe(map(pending => pending > 0));
    // Not while the previous reload is still loading: a second click must not send the requests twice
    this.canReload$ = combineLatest([this.activeEnvironment$, this.reloading$]).pipe(
      map(([environment, reloading]) => !!environment && !reloading)
    );
  }

  reloadMetadata() {
    if (this.session.environment && this.cacheStorage.pending === 0) {
      this.cacheStorage.reload();
    }
  }


  openDesktopEnvironmentDialog(){
    this.dialog.open(ConnectionsDesktopComponent, {
      contentClass: 'max-h-[min(800px,calc(100vh-2rem))] overflow-hidden p-0 sm:max-w-[560px]',
      // the dialog itself takes the focus on open: no field or list entry looks preselected
      autoFocus: 'dialog'
    })
  }  
}