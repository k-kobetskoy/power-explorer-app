import {
  AfterViewInit, Component, DestroyRef, ElementRef, NgZone, ViewChild, ViewEncapsulation, ChangeDetectionStrategy,
  ChangeDetectorRef, inject
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AsyncPipe } from '@angular/common';
import { map } from 'rxjs';

import { AngularSplitModule } from 'angular-split';
import { FormsModule } from '@angular/forms';
import { CodeEditorComponent } from './code-editor/code-editor.component';
import { QueryTreeButtonBlockComponent, XmlRequestEvent } from './query-tree-button-block/query-tree-button-block.component';
import { TreePanelComponent } from './tree-panel/tree-panel.component';
import { ControlPanelComponent } from './control-panel/control-panel.component';
import { ResultTableComponent, ResultViewOptions } from './result-table/result-table.component';
import { BrnTabsImports } from '@spartan-ng/brain/tabs';
import { ResultValueFormatService } from 'src/app/services/result-value-format.service';
import { UnparsedEditsService } from './services/unparsed-edits.service';
import { ShortcutDispatcherService } from './services/shortcuts/shortcut-dispatcher.service';
import { BrnToggle } from '@spartan-ng/brain/toggle';
import { NgIcon, provideIcons } from '@ng-icons/core';
import {
  lucideBookmark, lucideBraces, lucideChevronDown, lucideCode, lucideDatabase, lucideFileCode,
  lucideFileDown, lucideFolderOpen, lucideSave, lucideSaveAll, lucideX
} from '@ng-icons/lucide';
import { HlmDropdownMenuImports } from '@spartan-ng/helm/dropdown-menu';
import { HlmCheckbox } from '@spartan-ng/helm/checkbox';
import { HlmLabel } from '@spartan-ng/helm/label';
import { ShareLinkService } from './share-link/share-link.service';
import { SharedQueryStripComponent } from './share-link/shared-query-strip.component';
import { HlmTooltip } from '@spartan-ng/helm/tooltip';
import { TabScreen } from 'src/app/tabs/tab-screen';
import { OpenViewService } from './open-view/open-view.service';
import { QueryActionsService } from './services/shortcuts/query-actions.service';
import { ShortcutKeysService } from './services/shortcuts/shortcut-keys.service';
import { keysLabel, tooltipWithKeys } from './services/shortcuts/shortcut-table';
import { SavedQueriesService } from './saved-queries/saved-queries.service';
import { SavedQueryStripComponent } from './saved-queries/saved-query-strip.component';
import { CodeViewComponent } from './code-view/code-view.component';
import { CodePanelSettings } from './code-view/code-panel-settings';
import { CODE_MIN_WIDTH, SPLIT_MIN_WIDTH, XML_MIN_WIDTH, codePanelShare, codePanelWidth } from './code-view/code-panel-width';
import { MetadataPanelComponent } from './metadata-panel/metadata-panel.component';
import { MetadataPanelSettings } from './metadata-panel/metadata-panel-settings';
import {
  METADATA_CONTENT_MIN_WIDTH, METADATA_MIN_WIDTH, METADATA_SIDE_PADDING, MetadataLayout, metadataLayout
} from './metadata-panel/metadata-panel-width';
import { BuilderUiEventsService, MetadataRequestKind } from './services/builder-ui-events.service';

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
        BrnTabsImports,
        BrnToggle,
        HlmCheckbox,
        HlmLabel,
        NgIcon,
        HlmTooltip,
        HlmDropdownMenuImports,
        SavedQueryStripComponent,
        SharedQueryStripComponent,
        CodeViewComponent,
        MetadataPanelComponent,
        AsyncPipe
    ],
    providers: [provideIcons({
      lucideBookmark, lucideBraces, lucideChevronDown, lucideCode, lucideDatabase, lucideFileCode,
      lucideFileDown, lucideFolderOpen, lucideSave, lucideSaveAll, lucideX
    })]
})
export class QueryBuilderComponent implements AfterViewInit {
  selectedTabIndex = 0;

  /** What the result table says its view options are; the strip above it shows them and changes them through the table */
  viewOptions: ResultViewOptions = { showFormattedValues: this.valueFormatService.format === 'formatted', rawPanelOpen: false };

  @ViewChild('resultTable') resultTable: ResultTableComponent;
  @ViewChild('openButton') private openButton?: ElementRef<HTMLElement>;
  @ViewChild('saveButton') private saveButton?: ElementRef<HTMLElement>;
  @ViewChild('toolbar') private toolbar?: ElementRef<HTMLElement>;
  @ViewChild('editorFrame') private editorFrame?: ElementRef<HTMLElement>;
  @ViewChild(CodeViewComponent) private codeView?: CodeViewComponent;
  /** The content of both tabs, which the metadata panel narrows or covers. */
  @ViewChild('viewContent') private viewContent?: ElementRef<HTMLElement>;
  @ViewChild(MetadataPanelComponent) private metadataPanel?: MetadataPanelComponent;
  @ViewChild(QueryTreeButtonBlockComponent) private buttonBlock?: QueryTreeButtonBlockComponent;

  private readonly codeSettings = inject(CodePanelSettings);
  /** The code panel next to the XML editor, or over it when there is no room for both. */
  codeOpen = this.codeSettings.open;
  private codeShare = this.codeSettings.share;
  private readonly metadataSettings = inject(MetadataPanelSettings);
  metadataOpen = this.metadataSettings.open;
  private metadataStoredWidth = this.metadataSettings.width;
  /** The width of the XML tab, 0 until it is measured. */
  private totalWidth = 0;
  /** What the metadata panel leaves of it: the XML editor and the code panel share this. */
  private paneWidth = 0;
  private tabBeforePress = 0;
  /** A panel over the editor has to go, once the tab is measured. */
  private editorAwaited = false;
  readonly xmlMinWidth = XML_MIN_WIDTH;
  readonly codeMinWidth = CODE_MIN_WIDTH;
  readonly metadataMinAreaWidth = METADATA_MIN_WIDTH + METADATA_SIDE_PADDING;
  readonly contentMinAreaWidth = METADATA_CONTENT_MIN_WIDTH + METADATA_SIDE_PADDING;
  private readonly zone = inject(NgZone);
  private readonly destroyRef = inject(DestroyRef);

  readonly shareLinks = inject(ShareLinkService);
  private readonly openViews = inject(OpenViewService);
  readonly savedQueries = inject(SavedQueriesService);
  private readonly shortcuts = inject(ShortcutKeysService);
  readonly saveTooltip$ = this.shortcuts.keys$('save').pipe(map(keys => tooltipWithKeys('Save', keys)));

  constructor(
    private cdr: ChangeDetectorRef,
    private valueFormatService: ResultValueFormatService
  ) {
    // Starts the one key handler of the tab
    inject(ShortcutDispatcherService);
    // The text a failed Parse points to is on the Xml tab
    const destroyRef = inject(DestroyRef);
    const unparsedEdits = inject(UnparsedEditsService);
    unparsedEdits.showXmlTab$.pipe(takeUntilDestroyed(destroyRef)).subscribe(() => this.switchToTab(0));
    unparsedEdits.showEditor$.pipe(takeUntilDestroyed(destroyRef)).subscribe(() => {
      this.switchToTab(0);
      this.editorAwaited = true;
      this.uncoverEditor();
    });
    inject(BuilderUiEventsService).metadata$.pipe(takeUntilDestroyed(destroyRef)).subscribe(kind => this.onMetadataRequest(kind));
    const tabScreen = inject(TabScreen);
    // Behind the start screen the builder has nothing to open into or to save
    const actions = inject(QueryActionsService);
    const canRun = () => tabScreen.name === 'builder';
    destroyRef.onDestroy(actions.register('open', { canRun, run: () => this.openView() }));
    destroyRef.onDestroy(actions.register('open-saved', { canRun, run: () => void this.savedQueries.openList() }));
    destroyRef.onDestroy(actions.register('save', { canRun, run: () => void this.savedQueries.save() }));
  }

  ngAfterViewInit(): void {
    // The toolbar is as wide as the XML tab and stays on the screen with the Result tab
    const observer = new ResizeObserver(() => this.zone.run(() => this.measure()));
    observer.observe(this.toolbar!.nativeElement);
    this.destroyRef.onDestroy(() => observer.disconnect());
  }

  get codeCovered(): boolean {
    return this.codeOpen && this.paneWidth > 0 && this.paneWidth < SPLIT_MIN_WIDTH;
  }

  get codeWidth(): number {
    return codePanelWidth(this.paneWidth, this.codeShare);
  }

  private get metadata(): MetadataLayout {
    return metadataLayout(this.totalWidth, this.metadataOpen, this.metadataStoredWidth);
  }

  get metadataCovered(): boolean {
    return this.metadata.covered;
  }

  get metadataAreaWidth(): number {
    return this.metadata.panelWidth + METADATA_SIDE_PADDING;
  }

  setMetadataOpen(open: boolean): void {
    this.metadataSettings.open = open;
    this.updatePanes(() => this.metadataOpen = open);
  }

  /** Closed from inside, by its button or by the key: the focus goes to the toggle. */
  closeMetadata(): void {
    this.setMetadataOpen(false);
    this.buttonBlock?.focusMetadataToggle();
  }

  metadataResized(areaWidth: number | '*'): void {
    if (areaWidth === '*') return;

    const width = Math.round(areaWidth - METADATA_SIDE_PADDING);
    this.metadataSettings.width = width;
    this.updatePanes(() => this.metadataStoredWidth = width);
  }

  /** A metadata panel that lies over the tabs goes, so that they can be seen. That is not remembered. */
  uncoverContent(): void {
    if (!this.metadataCovered) return;

    const focusInPanel = !!this.metadataPanel?.hasFocus;
    this.updatePanes(() => this.metadataOpen = false);
    if (focusInPanel) {
      this.buttonBlock?.focusMetadataToggle();
    }
  }

  toggleCode(open: boolean): void {
    this.uncoverContent();
    this.setCodeOpen(open);
  }

  pickTab(tabIndex: number): void {
    this.uncoverContent();
    this.switchToTab(tabIndex);
  }

  setCodeOpen(open: boolean): void {
    this.codeOpen = open;
    this.codeSettings.open = open;
    this.cdr.markForCheck();
  }

  codeResized(width: number | '*'): void {
    if (width === '*') return;

    this.codeShare = codePanelShare(this.paneWidth, width);
    this.codeSettings.share = this.codeShare;
  }

  rememberTab(): void {
    this.tabBeforePress = this.selectedTabIndex;
  }

  showXml(): void {
    // Each press takes one panel off the XML
    if (this.metadataCovered) {
      this.uncoverContent();
    } else if (this.tabBeforePress === 0 && this.codeCovered) {
      this.setCodeOpen(false);
    }
  }

  private measure(): void {
    const toolbar = this.toolbar!.nativeElement;
    const { paddingLeft, paddingRight } = getComputedStyle(toolbar);
    const width = toolbar.clientWidth - parseFloat(paddingLeft) - parseFloat(paddingRight);
    // A tab that is not on the screen has no size
    if (width <= 0) return;

    this.updatePanes(() => this.totalWidth = width);
  }

  private updatePanes(change: () => void): void {
    const active = document.activeElement;
    const focusInEditor = !!this.editorFrame?.nativeElement.contains(active);
    const focusInContent = !!this.viewContent?.nativeElement.contains(active);
    change();
    this.paneWidth = this.metadata.contentWidth;
    this.uncoverEditor();
    this.cdr.detectChanges();
    // What lies under a panel cannot hold the focus
    if (this.metadataCovered) {
      if (focusInContent) this.metadataPanel?.focusSearch();
    } else if (focusInEditor && this.codeCovered) {
      this.codeView?.focusFormat();
    }
  }

  private onMetadataRequest(kind: MetadataRequestKind): void {
    if (kind === 'toggle' && this.metadataOpen) {
      if (this.metadataPanel?.hasFocus) this.closeMetadata();
      else this.setMetadataOpen(false);
    } else if (!this.metadataOpen) {
      this.setMetadataOpen(true);
    }
  }

  /** A panel over the editor comes back with the next start: closing it here is not remembered. */
  private uncoverEditor(): void {
    // A new tab that opens a query is not measured yet: `measure` calls this again
    if (!this.editorAwaited || !this.paneWidth) return;

    this.editorAwaited = false;
    if (this.metadataCovered) {
      this.metadataOpen = false;
      this.paneWidth = this.totalWidth;
      this.cdr.markForCheck();
    }
    if (this.codeCovered) {
      this.codeOpen = false;
      this.cdr.markForCheck();
    }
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

  openView() {
    this.openViews.open();
  }

  readonly showViews = () => this.openView();
  readonly openList = () => this.savedQueries.openList();
  readonly openXmlFile = () => this.savedQueries.openXmlFile();
  readonly save = () => this.savedQueries.save();
  readonly saveAs = () => this.savedQueries.saveAs();
  readonly saveToFile = () => this.savedQueries.saveToFile();

  /** The first key of the command, as the menus show it. Empty when it has none */
  keyHint(id: string): string {
    const [keys] = this.shortcuts.keysOf(id);
    return keys ? keysLabel(keys, this.shortcuts.host.isMac) : '';
  }

  // The dialog gives the focus back to where it was: the menu item is gone by then, its button is not
  fromOpenMenu(action: () => unknown): void {
    this.openButton?.nativeElement.focus();
    action();
  }

  fromSaveMenu(action: () => unknown): void {
    this.saveButton?.nativeElement.focus();
    action();
  }

  toggleTab() {
    this.switchToTab(this.selectedTabIndex === 0 ? 1 : 0);
  }

  handleExecuteXmlRequest(event: XmlRequestEvent) {
    
    this.uncoverContent();
    // Switch to the results tab
    if (this.selectedTabIndex !== 1) {
      this.selectedTabIndex = 1;
      this.cdr.markForCheck();
    }
    // The button block runs the query itself
  }
}
