/**
 * Does the actions of the cases the way a user does: clicks and keys on the real tree, forms and XML editor.
 * The only parity file that knows the markup.
 */
import { ComponentFixture, TestBed, discardPeriodicTasks, flush, tick } from '@angular/core/testing';
import { EditorView } from '@codemirror/view';
import { provideIcons } from '@ng-icons/core';
import {
  lucideArrowLeftRight, lucideArrowUpDown, lucideBox, lucideChevronDown, lucideChevronRight, lucideChevronsUpDown, lucideCopy, lucideDot,
  lucideEllipsis, lucideFunnel, lucideLink2, lucidePanelRight, lucidePlus, lucideRefreshCw, lucideSettings2, lucideTrash2, lucideX
} from '@ng-icons/lucide';
import { provideSpartanHlm } from '@spartan-ng/helm/utils';
import { distinctUntilChanged, map } from 'rxjs/operators';
import { vi } from 'vitest';
import { STATUS_ICONS } from '../../shared/status-icons';
import { CodeEditorComponent } from '../code-editor/code-editor.component';
import { ControlPanelComponent } from '../control-panel/control-panel.component';
import { BuilderCommandsService } from '../services/builder-commands.service';
import { QueryChecksService } from '../services/query-checks.service';
import { ShortcutDispatcherService } from '../services/shortcuts/shortcut-dispatcher.service';
import { UnparsedEditsChoice, UnparsedEditsService } from '../services/unparsed-edits.service';
import { TreePanelComponent } from '../tree-panel/tree-panel.component';
import { Action, ActionVerdicts, Field, State, Via } from './action-types';
import { BuilderDriver, DriverOptions } from './builder-driver';
import { NodePath, ServerBehaviour } from './case-types';

const ICONS = {
  lucideArrowLeftRight, lucideArrowUpDown, lucideBox, lucideChevronDown, lucideChevronRight, lucideChevronsUpDown, lucideCopy, lucideDot,
  lucideEllipsis, lucideFunnel, lucideLink2, lucidePanelRight, lucidePlus, lucideRefreshCw, lucideSettings2, lucideTrash2, lucideX, ...STATUS_ICONS
};

/** The inputs of the fields, by node and field. Operator and Value are found by their place: their ids depend on the column. */
const FIELDS: Record<string, Partial<Record<Field, string>>> = {
  'fetch': {
    'top': '#root-top', 'count': '#root-page-size', 'page': '#root-page', 'paging-cookie': '#root-paging-cookie',
    'datasource': '#root-data-source', 'distinct': '#distinct-checkbox', 'aggregate': '#aggregate-checkbox',
    'returntotalrecordcount': '#total-records-count-checkbox', 'latematerialize': '#late-materialize-checkbox',
    'useraworderby': '#use-raw-order-by-checkbox'
  },
  'entity': { 'name': '#entity-name' },
  'link-entity': {
    'name': '#link-entity-name', 'from': '#link-from-attribute', 'to': '#link-to-attribute', 'alias': '#link-alias',
    'link-type': '#link-type', 'intersect': '#intersect-checkbox', 'visible': '#visible-checkbox'
  },
  'attribute': {
    'name': '#attribute-name', 'alias': '#attribute-alias', 'role': '#attribute-use-as', 'dategrouping': '#attribute-date-grouping',
    'usertimezone': '#attribute-time-zone', 'distinct': '#attribute-distinct'
  },
  'filter': {
    'type': '#filter-type', 'hint': '#filter-hint', 'isquickfindfields': '#is-quick-find-fields-checkbox',
    'overridequickfindrecordlimitenabled': '#override-quick-find-record-limit-enabled-checkbox',
    'overridequickfindrecordlimitdisabled': '#override-quick-find-record-limit-disabled-checkbox'
  },
  'order': { 'attribute': '#order-attribute', 'alias': '#order-alias', 'descending': '#descending-checkbox', 'entityname': '#column-entity' },
  'condition': {
    'attribute': '#condition-attribute', 'entityname': '#column-entity', 'valueof': '#condition-valueof', 'operator': '[id$="-operator"]',
    'value': '#scalar-value, #string-value, #picklist-value, #boolean-value, #status-value'
  },
  'value': { 'text': '#value-text' },
};

// Without the line breaks and the indent, which the cases do not compare
const compact = (xml: string): string => xml.replace(/\n\s*/g, '');

const KEY_CODES: Record<string, number> = {
  Enter: 13, Escape: 27, Delete: 46, Backspace: 8, End: 35, Home: 36, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40
};

const consoleWarn = console.warn.bind(console);

// Angular warns with NG0956 on most renders. With thousands of these lines a long run of actions stops half way.
function hideListWarnings(): void {
  vi.spyOn(console, 'warn').mockImplementation((...args) => {
    if (!String(args[0]).startsWith('NG0956')) {
      consoleWarn(...args);
    }
  });
}

export class ActionDriver {
  /** How many times the question about unparsed edits was asked. */
  questions = 0;
  /** The XML before the last load or action that changed it. */
  previousXml: string;

  /** Each time the query becomes, or stops being, ready to run. */
  private executableChanges: boolean[] = [];

  private choice: UnparsedEditsChoice | undefined;

  private constructor(
    readonly builder: BuilderDriver,
    private readonly fixtures: ComponentFixture<unknown>[],
    private readonly page: HTMLElement,
    private readonly tree: HTMLElement,
    private readonly panel: HTMLElement,
    private readonly editor: HTMLElement,
  ) { }

  /** Must be called inside `fakeAsync`, and the test must end with `destroy`. */
  static start({ providers = [], ...options }: DriverOptions = {}): ActionDriver {
    hideListWarnings();
    const builder = BuilderDriver.start({ ...options, providers: [provideSpartanHlm(), provideIcons(ICONS), ...providers] });
    TestBed.inject(ShortcutDispatcherService);

    const panes: [ComponentFixture<unknown>, string][] = [
      [TestBed.createComponent(TreePanelComponent), 'builder'],
      [TestBed.createComponent(ControlPanelComponent), 'builder'],
      [TestBed.createComponent(CodeEditorComponent), 'editor'],
    ];
    // TestBed takes out the earlier component when it creates the next one: focus and the listeners on the document need all of them there
    const page = document.body.appendChild(document.createElement('div'));
    const [tree, panel, editor] = panes.map(([fixture, pane]) => {
      const host: HTMLElement = page.appendChild(fixture.nativeElement);
      host.dataset['pane'] = pane;
      fixture.detectChanges();
      return host;
    });

    const driver = new ActionDriver(builder, panes.map(([fixture]) => fixture), page, tree, panel, editor);
    TestBed.inject(UnparsedEditsService).questionOpened$.subscribe(() => driver.questions++);
    TestBed.inject(QueryChecksService).checks$.pipe(map(checks => checks.canExecute), distinctUntilChanged())
      .subscribe(executable => driver.executableChanges.push(executable));
    driver.settle();

    return driver;
  }

  destroy(): void {
    this.fixtures.forEach(fixture => fixture.destroy());
    this.page.remove();
    flush();
    discardPeriodicTasks();
  }

  load(text: string): void {
    this.changing(() => this.parse(text));
  }

  state(): State {
    const collapsed = this.builder.collapsedPaths();
    return { xml: this.xml(), selected: this.builder.selectedPath(), ...(collapsed.length && { collapsed }) };
  }

  /** From now on the server answers like this. Forgets the requests that were sent before. */
  answerFromNow(server: ServerBehaviour): void {
    this.builder.apply({ server });
    this.settle();
    this.builder.takeRequests();
    this.executableChanges = [];
  }

  /** What the checks say now, and what happened since the last call. */
  verdicts(): ActionVerdicts {
    return {
      executableChanges: this.executableChanges.splice(0),
      canExecute: this.builder.canExecute(),
      errors: this.builder.errors(),
      checking: this.builder.checking(),
      requests: this.builder.takeRequests()
    };
  }

  /** The text of the XML editor, without line breaks and indent. */
  editorXml(): string {
    return compact(this.editorView().state.doc.toString());
  }

  private xml(): string {
    return compact(this.builder.xml());
  }

  /** `answer` is given to the question about unparsed edits, when the action asks it. */
  perform(action: Action, answer?: UnparsedEditsChoice): void {
    this.choice = answer;
    this.changing(() => {
      this.run(action);
      this.answerQuestion();
    });
    this.choice = undefined;
  }

  // The command and not the key: the key does not run when there is nothing to undo, the command still asks about unparsed edits
  undo(): void {
    this.fromTree(() => TestBed.inject(BuilderCommandsService).undo());
  }

  redo(): void {
    this.fromTree(() => TestBed.inject(BuilderCommandsService).redo());
  }

  hasFocus(path: NodePath, field: Field): boolean {
    return document.activeElement === this.field(path, field);
  }

  /** Types into the XML editor without Parse. */
  editXml(text: string): void {
    const view = this.editorView();
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } });
    this.settle();
  }

  private changing(action: () => void): void {
    const xml = this.xml();
    action();
    this.settle();
    if (this.xml() !== xml) {
      this.previousXml = xml;
    }
  }

  private parse(text: string): void {
    this.editXml(text);
    this.press(this.find(this.editor, '.editor-parse-button'));
  }

  private run(action: Action): void {
    if ('on' in action) {
      this.select(action.on);
    }

    if ('add' in action) {
      this.select(action.to);
      const name = action.add === 'link-entity' ? 'link' : action.add;
      this.press(this.find(this.panel, `button[aria-label="Add ${name}"]`));
    } else if ('addAnother' in action) {
      this.press(this.command(action.addAnother, action.via, 'button[aria-label^="Add another"]', 'button[aria-label^="Add another"]'));
    } else if ('remove' in action) {
      this.remove(action.remove, action.via);
    } else if ('duplicate' in action) {
      this.fromTree(() => TestBed.inject(BuilderCommandsService).duplicate(this.builder.node(action.duplicate).id));
    } else if ('move' in action) {
      this.fromTree(() => TestBed.inject(BuilderCommandsService).move(this.builder.node(action.move).id, action.by));
    } else if ('turnOff' in action) {
      this.press(this.command(action.turnOff, action.via, '[data-testid="turn-off"][aria-label="Turn off"]', 'button[aria-label="Turn off"]'));
    } else if ('turnOn' in action) {
      this.press(this.command(action.turnOn, action.via, '[data-testid="turn-off"][aria-label="Turn on"]', 'button[aria-label="Turn on"]'));
    } else if ('parse' in action) {
      this.parse(action.parse);
    } else if ('reset' in action) {
      // Reset, Expand all and Collapse all have no button or key
      this.fromTree(() => TestBed.inject(BuilderCommandsService).reset());
    } else if ('undo' in action) {
      this.undo();
    } else if ('redo' in action) {
      this.redo();
    } else if ('select' in action) {
      this.select(action.select);
    } else if ('toggle' in action) {
      this.press(this.find(this.row(action.toggle), '.expand-icon'));
    } else if ('expandAll' in action) {
      this.fromTree(() => TestBed.inject(BuilderCommandsService).expandAll());
    } else if ('collapseAll' in action) {
      this.fromTree(() => TestBed.inject(BuilderCommandsService).collapseAll());
    } else if ('treeKey' in action) {
      this.fromTree(() => this.key(this.find(this.tree, '[data-tree]'), action.treeKey));
    } else {
      this.useForm(action);
    }
  }

  private useForm(action: Extract<Action, { on: NodePath }>): void {
    if ('write' in action) {
      this.write(this.field(action.on, action.write) as HTMLInputElement, action.text, action);
    } else if ('writeAndLeaveAtOnce' in action) {
      const input = this.field(action.on, action.writeAndLeaveAtOnce) as HTMLInputElement;
      this.typeAllButLast(input, action.text);
      input.blur();
    } else if ('writeThen' in action) {
      const input = this.field(action.on, action.field) as HTMLInputElement;
      this.press(input);
      this.letter(input, action.text);
      if (action.writeThen === 'undo') {
        this.undo();
      } else {
        this.key(input, 'Enter', { ctrlKey: true, shiftKey: true });
      }
    } else if ('pickTwo' in action) {
      for (const option of action.options) {
        this.pick(action.on, action.pickTwo, option);
      }
    } else if ('pick' in action) {
      this.pick(action.on, action.pick, action.option);
    } else if ('check' in action) {
      this.press(this.field(action.on, action.check));
    } else if ('clear' in action) {
      const field = this.field(action.on, action.clear).closest<HTMLElement>('app-float-field')!;
      this.press(this.find(field, 'button[aria-label^="Clear"]'));
    } else if ('compareWith' in action) {
      this.press(this.find(this.panel, `app-compare-mode-toggle button[value="${action.compareWith}"]`));
    } else if ('addValues' in action) {
      const input = this.find(this.panel, '#multi-values') as HTMLInputElement;
      this.type(input, action.addValues);
      this.key(input, 'Enter');
    } else if ('pasteValues' in action) {
      this.paste(this.find(this.panel, '#multi-values'), action.pasteValues);
    } else if ('removeValue' in action) {
      this.press(this.all(this.panel, '.chip-remove')[action.removeValue]);
    } else if ('removeAllValues' in action) {
      this.press(this.button(this.panel, 'Remove all values', 'Remove all'));
    } else if ('removeExtraValues' in action) {
      this.press(this.button(this.panel, 'Remove all'));
    } else if ('toggleOption' in action) {
      this.press(this.find(this.panel, 'button[id$="-values"]'));
      this.press(this.find(document.body, `hlm-select-item[data-value="${action.toggleOption}"]`));
      // The list stays open for the next check. A question closes it, and Escape would answer the question
      if (!TestBed.inject(UnparsedEditsService).asking) {
        this.key(document.activeElement as HTMLElement, 'Escape');
      }
    } else if ('writeFirst' in action) {
      this.type(this.find(this.panel, '#multi-value-first') as HTMLInputElement, action.writeFirst);
    } else if ('writeSecond' in action) {
      this.type(this.find(this.panel, '#multi-value-second') as HTMLInputElement, action.writeSecond);
    } else if ('pastePair' in action) {
      this.paste(this.find(this.panel, '#multi-value-first'), action.pastePair);
    } else if ('leavePair' in action) {
      const input = this.find(this.panel, '#multi-value-first');
      input.focus();
      input.blur();
    } else if ('emptyPair' in action) {
      const input = this.find(this.panel, '#multi-value-first') as HTMLInputElement;
      this.type(input, '');
      input.blur();
    } else if ('pickRelation' in action) {
      this.pickRelation(action.pickRelation);
    } else if ('listEntities' in action) {
      this.showList(action.listEntities);
    } else if ('addTargetLink' in action) {
      this.press(this.button(this.find(this.panel, '#link-join-status'), 'Add link'));
    } else if ('restoreRelation' in action) {
      this.press(this.button(this.find(this.panel, '#link-join-status'), 'Restore'));
    } else {
      this.press(this.find(this.panel, 'button[title^="Use "]'));
    }
  }

  private select(path: NodePath): void {
    if (this.builder.selectedPath() !== path) {
      this.press(this.row(path));
    }
  }

  private row(path: NodePath): HTMLElement {
    return this.find(this.tree, `#tree-node-${CSS.escape(this.builder.node(path).id)}`);
  }

  private command(path: NodePath, via: Via = 'form', inForm: string, inRow: string): HTMLElement {
    if (via === 'row') {
      return this.find(this.row(path), inRow);
    }
    this.select(path);
    return this.find(this.panel, inForm);
  }

  private remove(path: NodePath, via: Via | 'delete-key'): void {
    if (via === 'delete-key') {
      this.select(path);
      this.fromTree(() => this.key(this.find(this.tree, '[data-tree]'), 'Delete'));
    } else {
      this.press(this.command(path, via, 'button[aria-label="Delete node"]', '.remove-button'));
    }
  }

  // A command given in the tree starts with the user's input there, which the history of the app watches
  private fromTree(command: () => void): void {
    const tree = this.find(this.tree, '[data-tree]');
    tree.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    tree.focus();
    command();
    this.settle();
  }

  private field(path: NodePath, field: Field): HTMLElement {
    const tag = path.replace(/.*\//, '').replace(/\[\d+\]$/, '');
    const selector = FIELDS[tag]?.[field];
    if (!selector) {
      throw new Error(`A ${tag} has no field ${field}`);
    }
    const element = this.find(this.panel, selector);
    // The fields under Advanced take the focus only while the block is open
    const closed = element.closest('hlm-accordion-item')?.querySelector<HTMLElement>('hlm-accordion-trigger [aria-expanded="false"]');
    if (closed) {
      this.press(closed);
    }
    return element;
  }

  private pick(path: NodePath, field: Field, value: string): void {
    if (field === 'name' && this.builder.node(path).tagName === 'link-entity') {
      this.showList('all');
    }
    const control = this.field(path, field);
    this.press(control);
    const selector = control instanceof HTMLInputElement
      ? `[data-entity-option="${value}"], [data-link-option="entity:${value}"], hlm-autocomplete-item[data-value="${value}"]`
      : `hlm-select-item[data-value="${value}"]`;
    this.press(this.find(document.body, selector));
  }

  private showList(mode: 'all' | 'relationships'): void {
    const button = this.find(this.panel, `hlm-toggle-group button[value="${mode}"]`);
    if (button.dataset['state'] !== 'on') {
      this.press(button);
    }
  }

  private pickRelation(schemaName: string): void {
    this.showList('relationships');
    this.press(this.find(this.panel, '#link-entity-name'));
    const option = this.all(document.body, '[data-link-option]').find(item => item.dataset['linkOption']!.split(':')[2] === schemaName);
    if (!option) {
      throw new Error(`No relationship ${schemaName} in the list`);
    }
    this.press(option);
  }

  // Typing, then Enter or leaving the field, as with Tab or a click elsewhere
  private write(input: HTMLInputElement, text: string, { emptyFirst, enter }: { emptyFirst?: true; enter?: true }): void {
    if (emptyFirst) {
      this.type(input, '');
    }
    this.type(input, text);
    if (enter) {
      this.key(input, 'Enter');
    } else {
      input.dispatchEvent(new Event('change', { bubbles: true }));
      input.blur();
      this.settle();
    }
  }

  // Leaves the app no time to react to the last letter
  private typeAllButLast(input: HTMLInputElement, text: string): void {
    this.type(input, text.slice(0, -1));
    this.letter(input, text);
  }

  private letter(input: HTMLInputElement, value: string): void {
    input.dispatchEvent(new KeyboardEvent('keydown', { key: value.slice(-1) || 'Backspace', bubbles: true }));
    input.value = value;
    input.dispatchEvent(new InputEvent('input', { bubbles: true }));
  }

  /** Replaces the text of the input, one letter at a time. A question about unparsed edits stops the typing unless the edits are discarded. */
  private type(input: HTMLInputElement, text: string): void {
    if (document.activeElement !== input) {
      this.press(input);
    }
    // Typed letters make one step only in a field that has the focus
    if (document.activeElement !== input) {
      throw new Error(`The field ${input.id} did not take the focus`);
    }
    // A date comes from the calendar as a whole
    const atOnce = !text || input.type.startsWith('date');
    const prefixes = atOnce ? [text] : [...text].map((_, index) => text.slice(0, index + 1));
    for (const prefix of prefixes) {
      this.letter(input, prefix);
      this.settle();
      if (!this.answerQuestion()) {
        return;
      }
    }
  }

  private paste(input: HTMLElement, text: string): void {
    this.press(input);
    const clipboardData = new DataTransfer();
    clipboardData.setData('text', text);
    input.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
    this.settle();
  }

  private answerQuestion(): boolean {
    if (!TestBed.inject(UnparsedEditsService).asking) {
      return true;
    }
    if (!this.choice) {
      return false;
    }
    this.press(this.find(document.body, `[data-testid="unparsed-${this.choice}"]`));
    return this.choice === 'discard';
  }

  // As a mouse click: the element takes the focus, unless it asks not to
  private press(element: HTMLElement): void {
    const options = { bubbles: true, cancelable: true, detail: 1 };
    element.dispatchEvent(new PointerEvent('pointerdown', options));
    if (element.dispatchEvent(new MouseEvent('mousedown', options))) {
      element.focus();
    }
    element.dispatchEvent(new MouseEvent('mouseup', options));
    element.dispatchEvent(new MouseEvent('click', options));
    this.settle();
  }

  private key(element: HTMLElement, key: string, modifiers: { ctrlKey?: boolean; shiftKey?: boolean } = {}): void {
    element.dispatchEvent(new KeyboardEvent('keydown', { key, code: key, keyCode: KEY_CODES[key], bubbles: true, cancelable: true, ...modifiers }));
    this.settle();
  }

  // Lets the debounced writes, the renders and the answers of the server happen
  private settle(): void {
    for (let round = 0; round < 4; round++) {
      this.fixtures.forEach(fixture => fixture.detectChanges());
      tick(50);
      this.builder.settle();
    }
    this.fixtures.forEach(fixture => fixture.detectChanges());
  }

  // By the accessible name or by the text: Restore and "Add link" have a longer name than their text
  private button(root: HTMLElement, ...names: string[]): HTMLElement {
    const found = this.all(root, 'button').find(button => names.includes(button.getAttribute('aria-label') ?? '') || names.includes(button.textContent.trim()));
    if (!found) {
      throw new Error(`No button ${names.join(' or ')}`);
    }
    return found;
  }

  private editorView(): EditorView {
    return EditorView.findFromDOM(this.find(this.editor, '.cm-editor'))!;
  }

  private find(root: HTMLElement, selector: string): HTMLElement {
    const found = root.querySelector<HTMLElement>(selector);
    if (!found) {
      throw new Error(`Nothing matches ${selector}`);
    }
    return found;
  }

  private all(root: HTMLElement, selector: string): HTMLElement[] {
    return Array.from(root.querySelectorAll<HTMLElement>(selector));
  }
}
