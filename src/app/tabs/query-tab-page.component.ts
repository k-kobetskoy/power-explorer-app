import { AsyncPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { QueryBuilderComponent } from '../components/query-builder/query-builder.component';
import { ShortcutDispatcherService } from '../components/query-builder/services/shortcuts/shortcut-dispatcher.service';
import { StartScreenComponent } from './start-screen/start-screen.component';
import { SignInBarComponent } from './sign-in-bar/sign-in-bar.component';
import { SignInState } from './sign-in-state';
import { TabScreen } from './tab-screen';

/** The view of one tab. The builder, once shown, stays behind the start screen, so its query is kept */
@Component({
  selector: 'app-query-tab-page',
  imports: [AsyncPipe, QueryBuilderComponent, StartScreenComponent, SignInBarComponent],
  template: `
    @if (screen$ | async; as screen) {
      @if (screen === 'start') {
        <app-start-screen />
      }
      @if (screen === 'builder' && (signInNeeded$ | async)) {
        <app-sign-in-bar />
      }
      @if (tabScreen.builderShown) {
        <app-query-builder [hidden]="screen !== 'builder'" />
      }
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class QueryTabPageComponent {
  readonly tabScreen = inject(TabScreen);
  readonly screen$ = this.tabScreen.name$;
  readonly signInNeeded$ = inject(SignInState).needed$;

  constructor() {
    // The keys of the tabs and of Settings work before there is a builder
    inject(ShortcutDispatcherService);
  }
}
