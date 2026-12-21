import { Component, DestroyRef, ViewChild, ViewEncapsulation, ChangeDetectionStrategy, ChangeDetectorRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';

import { AngularSplitModule } from 'angular-split';
import { FormsModule } from '@angular/forms';
import { CodeEditorComponent } from './code-editor/code-editor.component';
import { QueryTreeButtonBlockComponent, XmlRequestEvent } from './query-tree-button-block/query-tree-button-block.component';
import { TreePanelComponent } from './tree-panel/tree-panel.component';
import { ControlPanelComponent } from './control-panel/control-panel.component';
import { ResultTableComponent, ResultViewOptions } from './result-table/result-table.component';
import { ConnectionsComponent } from '../toolbar/connections/connections.component';
import { SettingsComponent } from '../toolbar/settings/settings.component';
import { AppMenuComponent } from '../toolbar/app-menu/app-menu.component';
import { BrnTabsImports } from '@spartan-ng/brain/tabs';
import { ResultValueFormatService } from 'src/app/services/result-value-format.service';
import { UnparsedEditsService } from './services/unparsed-edits.service';
import { ShortcutDispatcherService } from './services/shortcuts/shortcut-dispatcher.service';
import { BrnToggle } from '@spartan-ng/brain/toggle';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideBraces, lucideSquare, lucideSquareCheck, lucideX } from '@ng-icons/lucide';

export const QUERY_BUILDER_COMPONENT_URL: string = '/querybuilder';

@Component({
    selector: 'app-query-builder',
    templateUrl: './query-builder.component.html',
    styleUrls: ['./query-builder.component.css'],
    encapsulation: ViewEncapsulation.None,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [
        AngularSplitModule,
        FormsModule,
        ResultTableComponent,
        CodeEditorComponent,
        QueryTreeButtonBlockComponent,
        TreePanelComponent,
        ControlPanelComponent,
        ConnectionsComponent,
        AppMenuComponent,
        SettingsComponent,
        BrnTabsImports,
        BrnToggle,
        NgIcon
    ],
    providers: [provideIcons({ lucideBraces, lucideSquare, lucideSquareCheck, lucideX })]
})
export class QueryBuilderComponent {
  selectedTabIndex = 0;

  /** What the result table says its view options are; the strip above it shows them and changes them through the table */
  viewOptions: ResultViewOptions = { showFormattedValues: this.valueFormatService.format === 'formatted', rawPanelOpen: false };

  @ViewChild('resultTable') resultTable: ResultTableComponent;

  constructor(
    private cdr: ChangeDetectorRef,
    private valueFormatService: ResultValueFormatService
  ) {
    // Starts the one key handler of the page
    inject(ShortcutDispatcherService);
    // The text a failed Parse points to is on the Xml tab
    inject(UnparsedEditsService).showEditor$.pipe(takeUntilDestroyed(inject(DestroyRef))).subscribe(() => this.switchToTab(0));
  }

  switchToTab(tabIndex: number) {
    if (this.selectedTabIndex === tabIndex) return;

    this.selectedTabIndex = tabIndex;
    this.cdr.markForCheck();
    
    // If switching to result tab, only trigger query execution if we already have results
    if (tabIndex === 1 && this.resultTable) {
      // Don't automatically trigger a new query
    }
  }

  toggleTab() {
    this.switchToTab(this.selectedTabIndex === 0 ? 1 : 0);
  }

  handleExecuteXmlRequest(event: XmlRequestEvent) {
    
    // Switch to the results tab
    if (this.selectedTabIndex !== 1) {
      this.selectedTabIndex = 1;
      this.cdr.markForCheck();
    }
    // The button block runs the query itself
  }
}
