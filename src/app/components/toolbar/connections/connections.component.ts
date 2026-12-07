import { Component, EventEmitter, OnInit, Output, Inject, ChangeDetectionStrategy } from '@angular/core';
import { HlmDialogService } from '@spartan-ng/helm/dialog';
import { Observable } from 'rxjs';
import { EnvironmentModel } from 'src/app/models/environment-model';
import { CommonModule } from '@angular/common';
import { ConnectionsDesktopComponent } from './connections-desktop/connections-desktop.component';
import { ACTIVE_ENVIRONMENT_MODEL } from 'src/app/models/tokens';
import { BehaviorSubject } from 'rxjs';
import { NgIcon } from '@ng-icons/core';
@Component({
    imports: [
        NgIcon,
        CommonModule
    ],
    selector: 'app-connections',
    templateUrl: './connections.component.html',
    changeDetection: ChangeDetectionStrategy.Eager,
    styleUrls: ['./connections.component.css']
})
export class ConnectionsComponent implements OnInit {

  @Output() onEnvironmentConnection = new EventEmitter<EnvironmentModel>()
  activeEnvironment$: Observable<EnvironmentModel>

  constructor(private dialog: HlmDialogService, @Inject(ACTIVE_ENVIRONMENT_MODEL) private activeEnvironment: BehaviorSubject<EnvironmentModel>) { }

  ngOnInit() {   
    this.activeEnvironment$ = this.activeEnvironment.asObservable();
  }


  openDesktopEnvironmentDialog(){
    this.dialog.open(ConnectionsDesktopComponent, {
      contentClass: 'max-h-[min(800px,calc(100vh-2rem))] overflow-hidden p-0 sm:max-w-[400px]',
      // the first field is not focused on open: a focus that is lost again would mark it as visited and show its error
      autoFocus: 'dialog',
      showCloseButton: false
    })
  }  
}