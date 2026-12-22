/**
 * Does the actions of the cases with the commands of the store, without the forms. Parse still goes through the XML
 * editor. What the driver decides itself (marked "Form logic") is what the forms have to take over when they move.
 */
import { ComponentFixture, TestBed, discardPeriodicTasks, flush, tick } from '@angular/core/testing';
import { EditorView } from '@codemirror/view';
import { provideIcons } from '@ng-icons/core';
import { lucideArrowLeftRight } from '@ng-icons/lucide';
import { provideSpartanHlm } from '@spartan-ng/helm/utils';
import { expect } from 'vitest';
import { CodeEditorComponent } from '../code-editor/code-editor.component';
import { suggestAlias } from '../control-panel/query-forms/helpers/aggregate-role';
import { BuilderState, Command, nodeOf } from '../core/command';
import {
  addValues, clearConditionColumn, removeValues, setCompareMode, setConditionColumn, setOperator, setPairValue, setPairValues, textOf,
  toggleOptionValues, trimPair
} from '../core/condition-commands';
import {
  setAggregateRole, setAttribute, setDateGrouping, setDistinct, setOrderAlias, setOrderColumn, setQuickFind, setQuickFindOverride, setTimeZone
} from '../core/field-commands';
import { LinkJoin, PairJoin, addTargetLink, changePair, pickManyToMany, pickRelation, restoreRelation, setLinkEntity } from '../core/link-commands';
import { ModelNode, attributeValue } from '../core/model-node';
import { reconcile } from '../core/reconcile';
import { addNode, duplicateNode, moveNode, removeNode, setDisabled } from '../core/structure-commands';
import { indexOf } from '../core/tree-index';
import { collapseAll, expandAll, select, toggleExpanded } from '../core/view-commands';
import { comparesColumns } from '../models/constants/column-comparison';
import { NODE_TAGS, NodeTag } from '../models/node-types';
import { splitPastedList, splitTypedValues } from '../services/multi-value-nodes.service';
import { NodeTreeService } from '../services/node-tree.service';
import { UnparsedEditsChoice, UnparsedEditsService } from '../services/unparsed-edits.service';
import { MIGRATED_FORM_TAGS } from '../store/old-tree-patcher';
import { readOldTree } from '../store/old-tree-reader';
import { QueryStore } from '../store/query-store';
import { CaseDriver } from './action-runner';
import { Action, Field, State } from './action-types';
import { BuilderDriver } from './builder-driver';
import { NodePath } from './case-types';
import { LOOKUPS, MAIN_SCHEMA, MANY_TO_MANY } from './dataverse-schemas';

type FormAction = Extract<Action, { on: NodePath }>;

/** The fields whose checkbox writes `true` or `false` and nothing else. */
const OVERRIDE_FIELDS = { overridequickfindrecordlimitenabled: 'enabled', overridequickfindrecordlimitdisabled: 'disabled' } as const;

// Without the line breaks and the indent, which the cases do not compare
const compact = (xml: string): string => xml.replace(/\n\s*/g, '');

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

const value = (node: ModelNode, name: string): string => attributeValue(node, name) ?? '';

const tableOf = (name: string) => MAIN_SCHEMA.find(table => same(table.logicalName, name));

/** The N:N pairs a link under `parent` can be on. */
function pairsOf(parent: string): (PairJoin & { schemaName: string })[] {
  return MANY_TO_MANY.filter(relation => relation.tables.includes(parent)).map(({ schemaName, intersect, tables, columns }) => {
    const own = tables.indexOf(parent);
    const other = 1 - own;
    return {
      schemaName,
      intersect: { entity: intersect, from: columns[own], to: tableOf(parent)!.primaryId },
      target: { entity: tables[other], from: tableOf(tables[other])!.primaryId, to: columns[other] }
    };
  });
}

/** The 1:N and N:1 relationships a link under `parent` can be on. */
function lookupsOf(parent: string): (LinkJoin & { schemaName: string })[] {
  return LOOKUPS.flatMap(({ schemaName, table, column, target, targetColumn }) => [
    ...(target === parent ? [{ schemaName, entity: table, from: column, to: targetColumn }] : []),
    ...(table === parent ? [{ schemaName, entity: target, from: targetColumn, to: column }] : [])
  ]);
}

export class CommandDriver implements CaseDriver {
  questions = 0;
  previousXml: string;

  private choice: UnparsedEditsChoice | undefined;
  /** Form logic: From and To of the relationship a link was on, by the id of the link. */
  private readonly leftRelations = new Map<string, { from: string; to: string }>();
  /** Form logic: the conditions whose pair was typed into, so leaving the pair trims it. */
  private readonly editedPairs = new Set<string>();

  private constructor(
    readonly builder: BuilderDriver,
    private readonly fixture: ComponentFixture<CodeEditorComponent>,
    private readonly page: HTMLElement,
    readonly store: QueryStore,
  ) { }

  /** Must be called inside `fakeAsync`, and the test must end with `destroy`. */
  static start(): CommandDriver {
    const builder = BuilderDriver.start({
      providers: [provideSpartanHlm(), provideIcons({ lucideArrowLeftRight }), { provide: MIGRATED_FORM_TAGS, useValue: new Set(NODE_TAGS) }]
    });
    const fixture = TestBed.createComponent(CodeEditorComponent);
    const page = document.body.appendChild(document.createElement('div'));
    page.appendChild(fixture.nativeElement);
    fixture.detectChanges();

    const driver = new CommandDriver(builder, fixture, page, TestBed.inject(QueryStore));
    TestBed.inject(UnparsedEditsService).questionOpened$.subscribe(() => driver.questions++);
    driver.settle();

    return driver;
  }

  destroy(): void {
    this.fixture.destroy();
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

  editorXml(): string {
    return compact(this.editorView().state.doc.toString());
  }

  editXml(text: string): void {
    const view = this.editorView();
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } });
    this.settle();
  }

  perform(action: Action, answer?: UnparsedEditsChoice): void {
    this.choice = answer;
    this.changing(() => {
      this.run(action);
      this.answerQuestion();
    });
    this.choice = undefined;
    this.expectSameTrees();
  }

  undo(): void {
    this.command(() => this.store.undo());
    this.expectSameTrees();
  }

  redo(): void {
    this.command(() => this.store.redo());
    this.expectSameTrees();
  }

  private run(action: Action): void {
    if ('on' in action) {
      this.select(action.on);
      this.useForm(action);
    } else if ('add' in action) {
      this.select(action.to);
      this.dispatch(addNode(this.id(action.to), action.add as NodeTag));
    } else if ('addAnother' in action) {
      if (action.via !== 'row') this.select(action.addAnother);
      const node = this.node(action.addAnother);
      this.dispatch(addNode(indexOf(this.store.state.tree).parentOf.get(node.id)!.id, node.tag));
    } else if ('remove' in action) {
      if (action.via !== 'row') this.select(action.remove);
      this.dispatch(removeNode(this.id(action.remove), { select: action.via === 'delete-key' ? 'next' : 'previous' }));
    } else if ('duplicate' in action) {
      this.dispatch(duplicateNode(this.id(action.duplicate)));
    } else if ('move' in action) {
      this.dispatch(moveNode(this.id(action.move), action.by));
    } else if ('turnOff' in action) {
      if (action.via !== 'row') this.select(action.turnOff);
      this.dispatch(setDisabled(this.id(action.turnOff), true));
    } else if ('turnOn' in action) {
      if (action.via !== 'row') this.select(action.turnOn);
      this.dispatch(setDisabled(this.id(action.turnOn), false));
    } else if ('parse' in action) {
      this.parse(action.parse);
    } else if ('reset' in action) {
      this.command(() => this.store.reset());
    } else if ('undo' in action) {
      this.command(() => this.store.undo());
    } else if ('redo' in action) {
      this.command(() => this.store.redo());
    } else if ('select' in action) {
      this.select(action.select);
    } else if ('toggle' in action) {
      this.dispatch(toggleExpanded(this.id(action.toggle)));
    } else if ('expandAll' in action) {
      this.dispatch(expandAll());
    } else if ('collapseAll' in action) {
      this.dispatch(collapseAll());
    } else {
      this.pressTreeKey(action.treeKey);
    }
  }

  private useForm(action: FormAction): void {
    const id = this.id(action.on);

    if ('write' in action) {
      this.write(id, action.write, action.text);
    } else if ('pick' in action) {
      this.pick(id, action.pick, action.option);
    } else if ('check' in action) {
      this.check(id, action.check);
    } else if ('clear' in action) {
      this.clear(id, action.clear);
    } else if ('compareWith' in action) {
      this.dispatch(setCompareMode(id, action.compareWith));
    } else if ('addValues' in action) {
      this.dispatch(addValues(id, splitTypedValues(action.addValues)));
    } else if ('pasteValues' in action) {
      this.dispatch(addValues(id, splitPastedList(action.pasteValues)));
    } else if ('removeValue' in action) {
      this.dispatch(removeValues(id, [this.valueNodes(id)[action.removeValue].id]));
    } else if ('removeAllValues' in action) {
      this.dispatch(removeValues(id, this.valueNodes(id).map(node => node.id)));
    } else if ('removeExtraValues' in action) {
      this.dispatch(removeValues(id, this.valueNodes(id).slice(2).map(node => node.id)));
    } else if ('toggleOption' in action) {
      const checked = this.valueNodes(id).filter(node => textOf(node) === action.toggleOption).map(node => node.id);
      this.dispatch(toggleOptionValues(id, { remove: checked, add: checked.length ? [] : [action.toggleOption] }));
    } else if ('writeFirst' in action) {
      this.writePair(id, 0, action.writeFirst);
    } else if ('writeSecond' in action) {
      this.writePair(id, 1, action.writeSecond);
    } else if ('pastePair' in action) {
      // Form logic: more values than the pair takes are refused
      const values = splitPastedList(action.pastePair);
      if (values.length <= 2) {
        this.editedPairs.add(id);
        this.dispatch(setPairValues(id, values));
      }
    } else if ('leavePair' in action) {
      if (this.editedPairs.has(id)) this.dispatch(trimPair(id));
    } else if ('emptyPair' in action) {
      if (this.writePair(id, 0, '')) this.dispatch(trimPair(id));
    } else if ('pickRelation' in action) {
      this.pickRelationship(id, action.pickRelation);
    } else if ('addTargetLink' in action) {
      this.dispatch(addTargetLink(id, this.pairOf(id)!.target));
    } else if ('restoreRelation' in action) {
      this.dispatch(restoreRelation(id, this.leftRelations.get(id)!));
    } else if ('useSuggestedAlias' in action) {
      this.dispatch(setAttribute(id, 'alias', suggestAlias(this.builder.node(action.on))!));
    } else if (!('listEntities' in action)) {
      throw new Error(`Only a field can do ${JSON.stringify(action)}`);
    }
  }

  private write(id: string, field: Field, text: string): void {
    const node = this.byId(id);

    if (field === 'text') {
      this.dispatch(setAttribute(id, 'valuenodeinnertext', text));
    } else if (field === 'name' && node.tag === 'entity') {
      this.dispatch(setAttribute(id, field, this.entityName(text)));
    } else if (field === 'name' && node.tag === 'link-entity') {
      // Form logic: a link takes only the name of an entity
      const entity = this.entityName(text);
      if (!entity || tableOf(entity)) this.setLinkName(id, entity);
    } else if (node.tag === 'order' && field === 'attribute') {
      this.dispatch(setOrderColumn(id, text));
    } else if (node.tag === 'order' && field === 'alias') {
      this.dispatch(setOrderAlias(id, text));
    } else if (node.tag === 'condition' && field === 'attribute') {
      this.setColumn(id, text);
    } else {
      this.rememberRelation(id, field);
      this.dispatch(setAttribute(id, field, text));
    }
  }

  private pick(id: string, field: Field, option: string): void {
    const node = this.byId(id);

    if (field === 'role') {
      this.dispatch(setAggregateRole(id, option));
    } else if (field === 'dategrouping') {
      this.dispatch(setDateGrouping(id, option));
    } else if (field === 'usertimezone') {
      this.dispatch(setTimeZone(id, option === 'utc'));
    } else if (field === 'operator') {
      this.dispatch(setOperator(id, option));
    } else if (field === 'name' && node.tag === 'link-entity') {
      this.setLinkName(id, option);
    } else {
      this.write(id, field, option);
    }
  }

  private check(id: string, field: Field): void {
    const on = value(this.byId(id), field) !== 'true';

    if (field === 'distinct' && this.byId(id).tag === 'attribute') {
      this.dispatch(setDistinct(id, on));
    } else if (field === 'isquickfindfields') {
      this.dispatch(setQuickFind(id, on));
    } else if (field in OVERRIDE_FIELDS) {
      this.dispatch(setQuickFindOverride(id, OVERRIDE_FIELDS[field as keyof typeof OVERRIDE_FIELDS], on));
    } else {
      this.dispatch(setAttribute(id, field, String(on)));
    }
  }

  private clear(id: string, field: Field): void {
    const node = this.byId(id);

    if (node.tag === 'condition' && field === 'attribute') {
      this.dispatch(clearConditionColumn(id));
    } else if (node.tag === 'condition' && field === 'valueof') {
      // Form logic: an operator that cannot compare columns leaves the column mode
      this.dispatch(comparesColumns(value(node, 'operator')) ? setAttribute(id, field, '') : setCompareMode(id, 'value'));
    } else if (node.tag === 'link-entity' && field === 'name') {
      this.setLinkName(id, '');
    } else {
      this.write(id, field, '');
    }
  }

  /** Form logic: the operator and the value go when the new name is another column than the one they belong to. */
  private setColumn(id: string, text: string): void {
    if (!text) {
      this.dispatch(clearConditionColumn(id));
      return;
    }

    const columns = tableOf(this.columnOwner(id))?.columns.map(column => column.logicalName) ?? [];
    const column = columns.find(name => same(name, text));
    const previous = value(this.byId(id), 'attribute');
    const reset = !!column && !same(column, previous) && (!previous || columns.some(name => same(name, previous)));

    this.dispatch(setConditionColumn(id, column ?? text, { reset }));
  }

  private columnOwner(id: string): string {
    const { nodes, parentOf } = indexOf(this.store.state.tree);
    const alias = value(this.byId(id), 'entityname');
    if (alias) {
      return value(nodes.find(node => node.tag === 'link-entity' && value(node, 'alias') === alias)!, 'name');
    }

    let owner = parentOf.get(id)!;
    while (owner.tag !== 'entity' && owner.tag !== 'link-entity') owner = parentOf.get(owner.id)!;
    return value(owner, 'name');
  }

  /** Form logic: the spaces go, and a name that differs from an entity only by case is that entity. */
  private entityName(text: string): string {
    return tableOf(text.trim())?.logicalName ?? text.trim();
  }

  private parentEntity(id: string): string {
    return value(indexOf(this.store.state.tree).parentOf.get(id)!, 'name');
  }

  /** Form logic: the N:N relationship whose intersect link this is. */
  private pairOf(id: string): PairJoin | undefined {
    const node = this.byId(id);
    return pairsOf(this.parentEntity(id)).find(({ intersect }) =>
      same(intersect.entity, value(node, 'name')) && same(intersect.from, value(node, 'from')) && same(intersect.to, value(node, 'to')));
  }

  private setLinkName(id: string, name: string): void {
    this.dispatch(setLinkEntity(id, name, { pairTarget: this.pairOf(id)?.target }));
  }

  private pickRelationship(id: string, schemaName: string): void {
    const parent = this.parentEntity(id);
    const current = this.pairOf(id);
    const pair = pairsOf(parent).find(relation => relation.schemaName === schemaName);

    if (pair) {
      this.dispatch(current ? changePair(id, pair, current.target) : pickManyToMany(id, pair));
    } else {
      const join = lookupsOf(parent).find(relation => relation.schemaName === schemaName)!;
      this.dispatch(pickRelation(id, join, { pairTarget: current?.target }));
    }
  }

  private rememberRelation(id: string, field: Field): void {
    if (field !== 'from' && field !== 'to') return;

    const node = this.byId(id);
    const from = value(node, 'from');
    const to = value(node, 'to');
    const known = lookupsOf(this.parentEntity(id))
      .some(relation => same(relation.entity, value(node, 'name')) && same(relation.from, from) && same(relation.to, to));
    if (known) {
      this.leftRelations.set(id, { from, to });
    }
  }

  /** False when the question about unparsed edits did not let the value through. */
  private writePair(id: string, index: number, text: string): boolean {
    this.editedPairs.add(id);
    return this.dispatch(setPairValue(id, index, text));
  }

  /** Form logic of the tree: the keys move the selection over the nodes that are shown. */
  private pressTreeKey(key: string): void {
    const { tree, selectedId, collapsedIds } = this.store.state;
    const { byId, parentOf } = indexOf(tree);
    const shown: ModelNode[] = [];
    const walk = (node: ModelNode) => {
      shown.push(node);
      if (!collapsedIds.has(node.id)) node.children.forEach(walk);
    };
    walk(tree);

    const current = byId.get(selectedId)!;
    const index = shown.indexOf(current);
    const parent = parentOf.get(selectedId);
    const open = current.children.length > 0 && !collapsedIds.has(current.id);
    const to = (node: ModelNode | undefined) => {
      if (node) this.dispatch(select(node.id));
    };

    switch (key) {
      case 'ArrowDown': return to(shown[index + 1]);
      case 'ArrowUp': return to(shown[Math.max(index - 1, 0)]);
      case 'Home': return to(shown[0]);
      case 'End': return to(shown[shown.length - 1]);
      case 'ArrowRight':
        if (current.children.length && !open) this.dispatch(toggleExpanded(current.id));
        else to(current.children[0]);
        return;
      default:
        if (open && parent) this.dispatch(toggleExpanded(current.id));
        else to(parent);
    }
  }

  private select(path: NodePath): void {
    if (this.builder.selectedPath() !== path) {
      this.dispatch(select(this.id(path)));
    }
  }

  private id(path: NodePath): string {
    return this.builder.node(path).id;
  }

  private node(path: NodePath): ModelNode {
    return this.byId(this.id(path));
  }

  private byId(id: string): ModelNode {
    return nodeOf(this.store.state, id)!;
  }

  private valueNodes(id: string): ModelNode[] {
    return this.byId(id).children.filter(child => child.tag === 'value');
  }

  private dispatch(command: Command): boolean {
    return this.command(() => this.store.dispatch(command));
  }

  /** False when a question stays open, or was answered with something else than Discard. */
  private command(run: () => void): boolean {
    // The history of the app counts a change soon after Undo only when the user did something
    document.dispatchEvent(new PointerEvent('pointerdown'));
    run();
    this.settle();
    return this.answerQuestion();
  }

  private parse(text: string): void {
    this.editXml(text);
    this.press(this.find(this.page, '.editor-parse-button'));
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

  private changing(action: () => void): void {
    const xml = this.xml();
    action();
    this.settle();
    if (this.xml() !== xml) {
      this.previousXml = xml;
    }
  }

  /** The old tree holds what the store has: nodes, attributes, closed nodes and selection. */
  expectSameTrees(): void {
    const nodeTree = TestBed.inject(NodeTreeService);
    const old = readOldTree(nodeTree.getNodeTree().value.root);
    const state: BuilderState = this.store.state;

    expect(reconcile(state.tree, old.tree)).toBe(state.tree);
    expect(new Set(old.collapsedIds)).toEqual(new Set(state.collapsedIds));
    expect(nodeTree.selectedNode.id).toBe(state.selectedId);
  }

  private xml(): string {
    return compact(this.builder.xml());
  }

  /** Lets the debounced renders and the answers of the server happen. */
  settle(): void {
    for (let round = 0; round < 4; round++) {
      this.fixture.detectChanges();
      tick(50);
      this.builder.settle();
    }
    this.fixture.detectChanges();
  }

  private editorView(): EditorView {
    return EditorView.findFromDOM(this.find(this.page, '.cm-editor'))!;
  }

  private find(root: HTMLElement, selector: string): HTMLElement {
    const found = root.querySelector<HTMLElement>(selector);
    if (!found) {
      throw new Error(`Nothing matches ${selector}`);
    }
    return found;
  }
}
