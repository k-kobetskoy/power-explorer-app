import { TestBed, fakeAsync } from '@angular/core/testing';
import { DEFAULT_QUERY_STORAGE_KEY, DefaultQueryService } from 'src/app/services/default-query.service';
import { DEFAULT_TOP_STORAGE_KEY, DefaultTop, DefaultTopService } from 'src/app/services/default-top.service';
import { removeAttribute, setAttribute } from '../core/field-commands';
import { addValues, setOperator } from '../core/condition-commands';
import { addTargetLink, pickManyToMany } from '../core/link-commands';
import { render } from '../core/render';
import { addNode, duplicateNode, moveNode, removeNode, setDisabled } from '../core/structure-commands';
import { indexOf } from '../core/tree-index';
import { collapseAll, select, toggleExpanded } from '../core/view-commands';
import { IAttributeData } from '../models/constants/attribute-data';
import { ActionDriver } from '../parity/action-driver';
import { NodePath } from '../parity/case-types';
import { CommandDriver } from '../parity/command-driver';
import { provideQueryBuilderTesting } from '../services/query-builder-test-providers';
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

const idOf = (driver: CommandDriver | ActionDriver, path: NodePath) => driver.builder.node(path).id;

function answer(driver: CommandDriver, choice: 'discard' | 'cancel' | 'parse'): void {
  document.querySelector<HTMLElement>(`[data-testid="unparsed-${choice}"]`)!.click();
  driver.settle();
}

describe('QueryStore', () => {
  describe('the default query (PER-356)', () => {
    const saved = '<fetch top="5"><entity name="contact"><attribute name="fullname" /></entity></fetch>';
    afterEach(() => {
      localStorage.removeItem(DEFAULT_QUERY_STORAGE_KEY);
      localStorage.removeItem(DEFAULT_TOP_STORAGE_KEY);
    });

    function start(stored: string | null): QueryStore {
      if (stored !== null) localStorage.setItem(DEFAULT_QUERY_STORAGE_KEY, stored);
      TestBed.configureTestingModule({ providers: provideQueryBuilderTesting() });
      return TestBed.inject(QueryStore);
    }

    const oneLine = (store: QueryStore) => render(store.state.tree).text.replace(/\s*\n\s*/g, '');
    const entityOf = (store: QueryStore) => store.state.tree.children[0];

    it('starts a new query, with its own top and not the default one', () => {
      const store = start(saved);

      expect(oneLine(store)).toBe(saved);
      expect(store.state.selectedId).toBe(entityOf(store).id);
      expect(store.isNewNode(entityOf(store).id)).toBe(false);
      expect(store.isUntouched).toBe(true);
      expect(store.isEmpty).toBe(false);
      expect(store.canUndo).toBe(false);
    });

    it('comes back with Reset, as one step', () => {
      const store = start(saved);
      store.dispatch(setAttribute(entityOf(store).id, 'name', 'lead'));
      expect(store.isUntouched).toBe(false);

      store.reset();
      expect(oneLine(store)).toBe(saved);

      store.undo();
      expect(entityOf(store).attributes).toEqual([{ name: 'name', value: 'lead' }]);
    });

    it('is what Reset gives after it is set, and no longer after it is removed', () => {
      const store = start(null);
      const defaultQuery = TestBed.inject(DefaultQueryService);
      expect(store.isEmpty).toBe(true);

      defaultQuery.set(saved);
      store.reset();
      expect(oneLine(store)).toBe(saved);

      defaultQuery.set(null);
      expect(store.isUntouched).toBe(true);
      store.reset();
      expect(store.isEmpty).toBe(true);
    });

    it('leaves a new query empty when it cannot be read, with the default top', () => {
      localStorage.setItem(DEFAULT_TOP_STORAGE_KEY, '7');
      const store = start('<fetch><entity name="account">');

      expect(oneLine(store)).toBe('<fetch top="7"><entity /></fetch>');
      expect(store.isEmpty).toBe(true);
      expect(TestBed.inject(DefaultQueryService).query!.error).toContain('Line 1');
    });
  });

  describe('the top of a new query', () => {
    afterEach(() => localStorage.removeItem(DEFAULT_TOP_STORAGE_KEY));

    function newQuery(setting?: DefaultTop): string {
      TestBed.configureTestingModule({ providers: provideQueryBuilderTesting() });
      if (setting !== undefined) TestBed.inject(DefaultTopService).setTop(setting);
      return render(TestBed.inject(QueryStore).state.tree).text;
    }

    it('is 10 by default', () => {
      expect(newQuery()).toBe('<fetch top="10">\n  <entity />\n</fetch>');
    });

    it('is taken from the default top setting', () => {
      expect(newQuery(250)).toBe('<fetch top="250">\n  <entity />\n</fetch>');
    });

    it('is missing when the setting is empty', () => {
      expect(newQuery(null)).toBe('<fetch>\n  <entity />\n</fetch>');
    });
  });

  describe('new nodes', () => {
    it('marks as new what "add" made, so that its form does not show errors yet', fakeAsync(() => {
      const driver = startLoaded();
      const isNew = (path: NodePath) => driver.store.isNewNode(idOf(driver, path));

      driver.store.dispatch(addNode(idOf(driver, 'entity'), 'filter'));
      driver.store.dispatch(duplicateNode(idOf(driver, ATTRIBUTE)));
      driver.store.dispatch(addValues(idOf(driver, CONDITION), ['b']));

      expect([isNew('entity/filter[1]'), isNew('entity/filter[1]/condition')]).toEqual([true, true]);
      expect([isNew('entity/attribute[1]'), isNew(`${CONDITION}/value`)]).toEqual([false, false]);
      driver.destroy();
    }));

    it('marks a new link to the target of a pair, and not the intersect link', fakeAsync(() => {
      const driver = startLoaded();
      const link = idOf(driver, 'entity/link-entity');
      driver.store.dispatch(pickManyToMany(link, {
        intersect: { entity: 'accountlead', from: 'accountid', to: 'accountid' },
        target: { entity: 'lead', from: 'leadid', to: 'leadid' }
      }));
      const intersect = driver.builder.node('entity/link-entity');

      driver.store.dispatch(addTargetLink(intersect.id, { entity: 'campaign', from: 'campaignid', to: 'campaignid' }));

      expect(driver.store.isNewNode(intersect.id)).toBe(false);
      expect(driver.store.isNewNode(idOf(driver, 'entity/link-entity/link-entity[1]'))).toBe(true);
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
      let first = true;
      const states = driver.store.state$.subscribe(() => {
        if (!first) tryDispatch('state');
        first = false;
      });
      driver.store.dispatch(setAttribute(id, 'alias', 'y'));
      states.unsubscribe();
      driver.settle();

      expect(refused).toEqual(['state']);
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

  describe('with the forms', () => {
    it('keeps the form, the focus and the cursor through commands on the structure', fakeAsync(() => {
      const driver = ActionDriver.start();
      driver.load(XML);
      const store = TestBed.inject(QueryStore);
      const settle = () => driver.perform({ select: driver.builder.selectedPath() });
      driver.perform({ select: SECOND });
      const selected = idOf(driver, SECOND);
      const [first, link, filter] = [idOf(driver, ATTRIBUTE), idOf(driver, 'entity/link-entity'), idOf(driver, 'entity/filter')];
      const input = document.querySelector<HTMLInputElement>('#attribute-alias')!;
      input.focus();
      input.setSelectionRange(2, 2);
      let trees = 0;
      store.tree$.subscribe(() => trees++);

      for (const command of [moveNode(selected, -1), setDisabled(filter, true), removeNode(first), setDisabled(selected, true), removeNode(link)]) {
        trees = 0;

        store.dispatch(command);
        settle();

        expect(trees).toBe(1);
        expect(document.querySelector('#attribute-alias')).toBe(input);
        expect(document.activeElement).toBe(input);
        expect([input.value, input.selectionStart]).toEqual(['total', 2]);
      }
      driver.destroy();
    }));
  });
});
