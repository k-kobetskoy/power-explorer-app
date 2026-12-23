import { TestBed, fakeAsync } from '@angular/core/testing';
import { removeAttribute, setAttribute } from '../core/field-commands';
import { addValues, setOperator } from '../core/condition-commands';
import { addTargetLink, pickManyToMany } from '../core/link-commands';
import { addNode, duplicateNode, moveNode, removeNode, setDisabled } from '../core/structure-commands';
import { indexOf } from '../core/tree-index';
import { collapseAll, select, toggleExpanded } from '../core/view-commands';
import { IAttributeData } from '../models/constants/attribute-data';
import { NODE_TAGS } from '../models/node-types';
import { ActionDriver } from '../parity/action-driver';
import { NodePath } from '../parity/case-types';
import { CommandDriver } from '../parity/command-driver';
import { NodeTreeService } from '../services/node-tree.service';
import { TestNode } from '../services/query-testing';
import { MIGRATED_FORM_TAGS } from './old-tree-patcher';
import { QueryStore } from './query-store';

const XML = '<fetch top="50"><entity name="account"><attribute name="name" /><attribute name="revenue" alias="total" />'
  + '<link-entity name="contact" from="contactid" to="primarycontactid" />'
  + '<filter><condition attribute="name" operator="eq" value="a" /></filter></entity></fetch>';

const UNPARSED = '<fetch top="99"><entity name="lead" /></fetch>';

const ATTRIBUTE = 'entity/attribute';
const SECOND = 'entity/attribute[1]';
const CONDITION = 'entity/filter/condition';

const alias = { EditorName: 'alias' } as IAttributeData;

function startLoaded(): CommandDriver {
  const driver = CommandDriver.start();
  driver.load(XML);
  return driver;
}

const oldNode = (node: TestNode) => TestBed.inject(NodeTreeService).findNode(node.id)!;

const idOf = (driver: CommandDriver | ActionDriver, path: NodePath) => driver.builder.node(path).id;

/** Counts the events of the old tree from now on. */
function countEvents() {
  const nodeTree = TestBed.inject(NodeTreeService);
  const counts = { nodeTree: 0, treeChanged: 0 };
  nodeTree.getNodeTree().subscribe(() => counts.nodeTree++);
  nodeTree.treeChanged$.subscribe(() => counts.treeChanged++);
  counts.nodeTree = 0;
  return counts;
}

function answer(driver: CommandDriver, choice: 'discard' | 'cancel' | 'parse'): void {
  document.querySelector<HTMLElement>(`[data-testid="unparsed-${choice}"]`)!.click();
  driver.settle();
}

describe('QueryStore', () => {
  describe('the old tree', () => {
    it('keeps the objects of the nodes through commands', fakeAsync(() => {
      const driver = startLoaded();
      const attribute = driver.builder.node(SECOND);
      const condition = driver.builder.node(CONDITION);

      driver.store.dispatch(setAttribute(attribute.id, 'alias', 'sum'));
      driver.store.dispatch(moveNode(attribute.id, -1));
      driver.store.dispatch(addNode(idOf(driver, 'entity'), 'order'));
      driver.settle();

      expect(driver.builder.node(ATTRIBUTE)).toBe(attribute);
      expect(driver.builder.node(CONDITION)).toBe(condition);
      driver.destroy();
    }));

    it('takes a removed attribute away from the old node', fakeAsync(() => {
      const driver = startLoaded();
      const node = oldNode(driver.builder.node(SECOND));

      driver.store.dispatch(removeAttribute(node.id, 'alias'));
      driver.settle();

      expect(node.findAttribute('alias')).toBeUndefined();
      expect(driver.builder.xml()).not.toContain('total');
      driver.destroy();
    }));

    it('keeps a node closed that was closed by a click', fakeAsync(() => {
      const driver = startLoaded();
      // Closing a node reports nothing
      TestBed.inject(NodeTreeService).toggleNode(oldNode(driver.builder.node('entity/filter')));

      driver.store.dispatch(setAttribute(idOf(driver, ATTRIBUTE), 'alias', 'x'));
      driver.settle();

      expect(driver.builder.collapsedPaths()).toEqual(['entity/filter']);
      driver.destroy();
    }));

    it('keeps a write of a form that the store has not read yet', fakeAsync(() => {
      const driver = startLoaded();
      const second = idOf(driver, SECOND);
      driver.builder.node(ATTRIBUTE).setAttribute(alias, 'direct');

      driver.store.dispatch(setAttribute(second, 'alias', 'command'));
      driver.settle();

      expect(driver.builder.xml()).toContain('alias="direct"');
      expect(driver.builder.xml()).toContain('alias="command"');
      driver.destroy();
    }));

    it('reports a change of a field once, without a new list of nodes', fakeAsync(() => {
      const driver = startLoaded();
      const id = idOf(driver, ATTRIBUTE);
      const counts = countEvents();

      driver.store.dispatch(setAttribute(id, 'alias', 'x'));

      expect(counts).toEqual({ nodeTree: 0, treeChanged: 1 });
      driver.destroy();
    }));

    it('reports a change of the structure once on each stream', fakeAsync(() => {
      const driver = startLoaded();
      const [entity, filter, second] = [idOf(driver, 'entity'), idOf(driver, 'entity/filter'), idOf(driver, SECOND)];
      const counts = countEvents();

      for (const command of [addNode(entity, 'filter'), moveNode(second, -1), setDisabled(filter, true), removeNode(second)]) {
        counts.nodeTree = counts.treeChanged = 0;

        driver.store.dispatch(command);

        expect(counts).toEqual({ nodeTree: 1, treeChanged: 1 });
      }
      driver.destroy();
    }));

    it('is drawn again after a view command, with no change of the query', fakeAsync(() => {
      const driver = startLoaded();
      const filter = idOf(driver, 'entity/filter');
      const counts = countEvents();

      driver.store.dispatch(toggleExpanded(filter));

      expect(counts).toEqual({ nodeTree: 1, treeChanged: 0 });
      expect(driver.builder.node(CONDITION).visible).toBe(false);

      counts.nodeTree = 0;
      driver.store.dispatch(select(filter));

      expect(counts).toEqual({ nodeTree: 0, treeChanged: 0 });
      driver.destroy();
    }));

    it('marks as new what "add" made, so that its form does not show errors yet', fakeAsync(() => {
      const driver = startLoaded();
      const nodeTree = TestBed.inject(NodeTreeService);
      const isNew = (path: NodePath) => nodeTree.isNewNode(oldNode(driver.builder.node(path)));

      driver.store.dispatch(addNode(idOf(driver, 'entity'), 'filter'));
      driver.store.dispatch(duplicateNode(idOf(driver, ATTRIBUTE)));
      driver.store.dispatch(addValues(idOf(driver, CONDITION), ['b']));

      expect([isNew('entity/filter[1]'), isNew('entity/filter[1]/condition')]).toEqual([true, true]);
      expect([isNew('entity/attribute[1]'), isNew(`${CONDITION}/value`)]).toEqual([false, false]);
      driver.destroy();
    }));

    it('marks a new link to the target of a pair, and not the intersect link', fakeAsync(() => {
      const driver = startLoaded();
      const nodeTree = TestBed.inject(NodeTreeService);
      const link = idOf(driver, 'entity/link-entity');
      driver.store.dispatch(pickManyToMany(link, {
        intersect: { entity: 'accountlead', from: 'accountid', to: 'accountid' },
        target: { entity: 'lead', from: 'leadid', to: 'leadid' }
      }));
      const intersect = driver.builder.node('entity/link-entity');

      driver.store.dispatch(addTargetLink(intersect.id, { entity: 'campaign', from: 'campaignid', to: 'campaignid' }));

      expect(nodeTree.isNewNode(oldNode(intersect))).toBe(false);
      expect(nodeTree.isNewNode(oldNode(driver.builder.node('entity/link-entity/link-entity[1]')))).toBe(true);
      driver.destroy();
    }));
  });

  describe('dispatch', () => {
    it('does nothing for a node that is gone', fakeAsync(() => {
      const driver = startLoaded();
      const gone = idOf(driver, ATTRIBUTE);
      driver.store.dispatch(removeNode(gone));
      driver.settle();
      const state = driver.store.state;

      driver.store.dispatch(setAttribute(gone, 'alias', 'x'));
      driver.settle();

      expect(driver.store.state).toBe(state);
      driver.store.undo();
      expect(driver.builder.xml()).toContain('<attribute name="name" />');
      driver.destroy();
    }));

    it('does not ask about unparsed text when the query would not change', fakeAsync(() => {
      const driver = startLoaded();
      const [condition, attribute] = [idOf(driver, CONDITION), idOf(driver, ATTRIBUTE)];
      driver.editXml(UNPARSED);

      driver.store.dispatch(setOperator(condition, 'eq'));
      driver.store.dispatch(moveNode(attribute, -1));
      driver.store.dispatch(setAttribute(attribute, 'name', 'name'));
      driver.store.dispatch(collapseAll());
      driver.settle();

      expect(driver.questions).toBe(0);
      expect(driver.editorXml()).toBe(UNPARSED);
      driver.destroy();
    }));

    it('computes the command again from the state of the moment of the answer', fakeAsync(() => {
      const driver = startLoaded();
      const second = idOf(driver, SECOND);
      driver.editXml(UNPARSED);
      driver.store.dispatch(setAttribute(second, 'alias', 'command'));
      driver.settle();

      driver.builder.node(ATTRIBUTE).setAttribute(alias, 'meanwhile');
      answer(driver, 'discard');

      expect(driver.builder.xml()).toContain('alias="meanwhile"');
      expect(driver.builder.xml()).toContain('alias="command"');
      driver.destroy();
    }));

    for (const [choice, runs] of [['discard', 1], ['cancel', 0], ['parse', 0]] as const) {
      it(`runs what follows the command ${runs} time(s) after "${choice}"`, fakeAsync(() => {
        const driver = startLoaded();
        let after = 0;
        const entity = idOf(driver, 'entity');
        driver.editXml(UNPARSED);

        driver.store.dispatch(addNode(entity, 'order'), { after: () => after++ });
        driver.settle();
        expect(after).toBe(0);
        answer(driver, choice);

        expect(after).toBe(runs);
        driver.destroy();
      }));
    }

    it('does not run what follows a command that changed nothing', fakeAsync(() => {
      const driver = startLoaded();
      let after = 0;

      driver.store.dispatch(moveNode(idOf(driver, ATTRIBUTE), -1), { after: () => after++ });

      expect(after).toBe(0);
      driver.destroy();
    }));

    it('refuses a command from an event of the change that is being applied', fakeAsync(() => {
      const driver = startLoaded();
      const id = idOf(driver, ATTRIBUTE);
      const refused: string[] = [];
      const tryDispatch = (from: string) => {
        try {
          driver.store.dispatch(setAttribute(id, 'alias', 'again'));
        } catch {
          refused.push(from);
        }
      };
      const changes = TestBed.inject(NodeTreeService).treeChanged$.subscribe(() => tryDispatch('old tree'));
      driver.store.dispatch(setAttribute(id, 'alias', 'x'));
      changes.unsubscribe();

      let first = true;
      const states = driver.store.state$.subscribe(() => {
        if (!first) tryDispatch('state');
        first = false;
      });
      driver.store.dispatch(setAttribute(id, 'alias', 'y'));
      states.unsubscribe();
      driver.settle();

      expect(refused).toEqual(['old tree', 'state']);
      driver.destroy();
    }));

    it('gives the new state to who reads it from an event of the old tree', fakeAsync(() => {
      const driver = startLoaded();
      const id = idOf(driver, ATTRIBUTE);
      const seen: string[] = [];
      TestBed.inject(NodeTreeService).treeChanged$.subscribe(() =>
        seen.push(indexOf(driver.store.state.tree).byId.get(id)!.attributes.map(attribute => attribute.value).join()));

      driver.store.dispatch(setAttribute(id, 'alias', 'x'));

      expect(seen).toEqual(['name,x']);
      driver.destroy();
    }));
  });

  describe('epoch', () => {
    it('grows on Undo, Redo, reset and Parse, and on nothing else', fakeAsync(() => {
      const driver = startLoaded();
      const epoch = () => driver.store.state.epoch;
      const start = epoch();

      driver.store.dispatch(setAttribute(idOf(driver, ATTRIBUTE), 'alias', 'x'));
      driver.builder.node(ATTRIBUTE).setAttribute(alias, 'y');
      driver.settle();
      expect(epoch()).toBe(start);

      driver.store.undo();
      expect(epoch()).toBe(start + 1);
      driver.store.redo();
      expect(epoch()).toBe(start + 2);
      driver.store.reset();
      expect(epoch()).toBe(start + 3);
      driver.load(XML);
      expect(epoch()).toBe(start + 4);
      driver.destroy();
    }));

    it('drops a command of a form from before the query was replaced, without a question', fakeAsync(() => {
      const driver = startLoaded();
      const id = idOf(driver, ATTRIBUTE);
      const epoch = driver.store.state.epoch;
      driver.store.dispatch(setAttribute(id, 'alias', 'x'), { epoch });
      driver.settle();
      driver.store.undo();
      driver.settle();
      driver.editXml(UNPARSED);
      let after = 0;

      driver.store.dispatch(setAttribute(id, 'alias', 'late'), { epoch, after: () => after++ });
      driver.settle();

      expect([driver.questions, after]).toEqual([0, 0]);
      expect(driver.builder.xml()).not.toContain('late');
      driver.destroy();
    }));

    it('never shows a selected node that is not in the tree', fakeAsync(() => {
      const driver = startLoaded();
      const broken: string[] = [];
      driver.store.state$.subscribe(({ tree, selectedId }) => {
        if (!indexOf(tree).byId.has(selectedId)) broken.push(selectedId);
      });

      driver.store.dispatch(addNode(idOf(driver, 'entity'), 'filter'));
      driver.store.undo();
      driver.store.redo();
      driver.store.reset();
      driver.load(XML);

      expect(broken).toEqual([]);
      driver.destroy();
    }));
  });

  // Every form has moved, so one tag is taken out to stand for a form that has not
  describe('with the old forms', () => {
    const migrated = new Set(NODE_TAGS.filter(tag => tag !== 'link-entity'));

    function startWithForms() {
      const driver = ActionDriver.start({ providers: [{ provide: MIGRATED_FORM_TAGS, useValue: migrated }] });
      driver.load(XML);
      const store = TestBed.inject(QueryStore);
      const settle = () => driver.perform({ select: driver.builder.selectedPath() });
      return { driver, store, settle };
    }

    it('refuses to change the attributes of the selected node, before anything is written', fakeAsync(() => {
      const { driver, store, settle } = startWithForms();
      driver.perform({ select: 'entity/link-entity' });
      const id = idOf(driver, 'entity/link-entity');
      const xml = driver.state().xml;
      const state = store.state;
      const counts = countEvents();

      expect(() => store.dispatch(setAttribute(id, 'alias', 'x'))).toThrowError(/has not moved to the store/);
      settle();

      expect(counts).toEqual({ nodeTree: 0, treeChanged: 0 });
      expect(driver.state().xml).toBe(xml);
      expect(store.state).toBe(state);
      driver.destroy();
    }));

    it('changes a node that is not selected', fakeAsync(() => {
      const { driver, store, settle } = startWithForms();
      driver.perform({ select: ATTRIBUTE });

      store.dispatch(setAttribute(idOf(driver, SECOND), 'alias', 'other'));
      settle();

      expect(driver.state().xml).toContain('alias="other"');
      driver.destroy();
    }));

    it('keeps the form, the focus and the cursor through commands on the structure', fakeAsync(() => {
      const { driver, store, settle } = startWithForms();
      driver.perform({ select: SECOND });
      const selected = idOf(driver, SECOND);
      const [first, link, filter] = [idOf(driver, ATTRIBUTE), idOf(driver, 'entity/link-entity'), idOf(driver, 'entity/filter')];
      const input = document.querySelector<HTMLInputElement>('#attribute-alias')!;
      input.focus();
      input.setSelectionRange(2, 2);
      const counts = countEvents();

      for (const command of [moveNode(selected, -1), setDisabled(filter, true), removeNode(first), setDisabled(selected, true), removeNode(link)]) {
        counts.nodeTree = counts.treeChanged = 0;

        store.dispatch(command);
        settle();

        expect(counts).toEqual({ nodeTree: 1, treeChanged: 1 });
        expect(document.querySelector('#attribute-alias')).toBe(input);
        expect(document.activeElement).toBe(input);
        expect([input.value, input.selectionStart]).toEqual(['total', 2]);
      }
      driver.destroy();
    }));
  });
});
