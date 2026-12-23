/** Undo, Redo and reset of the query store. */
import { TestBed, fakeAsync, flush } from '@angular/core/testing';
import { Command } from '../core/command';
import { setAttribute } from '../core/field-commands';
import { pickRelation } from '../core/link-commands';
import { QueryNodeData } from '../models/constants/query-node-data';
import { provideQueryBuilderTesting } from '../services/query-builder-test-providers';
import { queryText } from '../services/query-model-testing';
import { HISTORY_LIMIT, HISTORY_SETTLE_MS } from '../services/query-history.service';
import { TestNode, TestQuery, testQuery } from '../services/query-testing';
import { QueryStore } from './query-store';

describe('History of the query store', () => {
  let query: TestQuery;
  let store: QueryStore;

  const entity = () => query.root.next!;
  const add = (label: string) => query.addNode(label, entity());
  const nameOf = (node: TestNode) => node.value('name');

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [...provideQueryBuilderTesting(), { provide: HISTORY_SETTLE_MS, useValue: 0 }] });
    query = testQuery();
    store = query.store;
  });

  describe('steps', () => {
    it('starts with nothing to undo or redo', () => {
      expect(store.canUndo).toBe(false);
      expect(store.canRedo).toBe(false);
    });

    it('undoes and redoes an added node, which keeps its id', fakeAsync(() => {
      const id = add(QueryNodeData.Attribute.NodeName).id;
      expect(store.canUndo).toBe(true);

      store.undo();
      expect(entity().next).toBeNull();
      expect(store.canRedo).toBe(true);

      store.redo();
      expect(entity().next!.id).toBe(id);
      expect(store.canRedo).toBe(false);
      flush();
    }));

    it('brings a removed node back with its id, as another query for the forms', fakeAsync(() => {
      const attribute = add(QueryNodeData.Attribute.NodeName);
      attribute.setAttribute('name', 'name');
      const before = queryText();
      query.removeNode(attribute);
      expect(queryText()).not.toBe(before);
      const epoch = store.state.epoch;

      store.undo();

      expect(queryText()).toBe(before);
      expect(entity().next!.id).toBe(attribute.id);
      expect(store.state.epoch).toBe(epoch + 1);
      flush();
    }));

    it('makes one step of a filter with its first condition', fakeAsync(() => {
      add(QueryNodeData.Filter.NodeName);

      store.undo();

      expect(entity().next).toBeNull();
      expect(store.canUndo).toBe(false);
      flush();
    }));

    it('makes one step of several attributes written in one action', fakeAsync(() => {
      const link = add(QueryNodeData.Link.NodeName);
      store.dispatch(pickRelation(link.id, { entity: 'contact', from: 'parentcustomerid', to: 'accountid' }));

      store.undo();

      expect(entity().next!.attributes.length).toBe(0);
      expect(queryText()).toContain('<link-entity />');
      store.undo();
      expect(entity().next).toBeNull();
      flush();
    }));

    it('clears redo when something new is done', fakeAsync(() => {
      add(QueryNodeData.Attribute.NodeName);
      store.undo();
      expect(store.canRedo).toBe(true);

      add(QueryNodeData.Order.NodeName);

      expect(store.canRedo).toBe(false);
      flush();
    }));

    it('does not count a change that leaves the query as it was', fakeAsync(() => {
      const attribute = add(QueryNodeData.Attribute.NodeName);
      attribute.setAttribute('name', 'name');
      store.undo();
      store.redo();
      const steps = store.canUndo;

      attribute.setAttribute('name', 'name');

      expect(store.canUndo).toBe(steps);
      expect(store.canRedo).toBe(false);
      flush();
    }));

    it('keeps at most HISTORY_LIMIT steps', fakeAsync(() => {
      for (let step = 0; step < HISTORY_LIMIT + 5; step++) {
        add(QueryNodeData.Attribute.NodeName);
      }

      let undone = 0;
      while (store.canUndo) {
        store.undo();
        undone++;
      }

      expect(undone).toBe(HISTORY_LIMIT);
      flush();
    }));
  });

  describe('typing', () => {
    let input: HTMLInputElement;
    let attribute: TestNode;

    beforeEach(() => {
      input = document.body.appendChild(document.createElement('input'));
      attribute = add(QueryNodeData.Attribute.NodeName);
    });

    afterEach(() => input.remove());

    // As a field does: the command goes out while the input event is handled
    function send(command: Command): void {
      input.addEventListener('input', () => store.dispatch(command), { once: true });
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
    const type = (text: string) => send(setAttribute(attribute.id, 'name', text));

    it('is one step for a word while the field keeps the focus', fakeAsync(() => {
      input.focus();
      ['n', 'na', 'nam', 'name'].forEach(type);

      store.undo();

      expect(entity().next!.id).toBe(attribute.id);
      expect(entity().next!.attributes.length).toBe(0);
      store.undo();
      expect(entity().next).toBeNull();
      flush();
    }));

    it('is a new step once the field lost the focus', fakeAsync(() => {
      input.focus();
      type('a');
      input.blur();
      input.focus();
      type('ab');

      store.undo();

      expect(nameOf(entity().next!)).toBe('a');
      flush();
    }));

    it('is a step per change when nothing has the focus', fakeAsync(() => {
      attribute.setAttribute('name', 'a');
      attribute.setAttribute('name', 'ab');

      store.undo();

      expect(nameOf(entity().next!)).toBe('a');
      flush();
    }));
  });

  describe('selection', () => {
    it('goes to the node that came back', fakeAsync(() => {
      const first = add(QueryNodeData.Attribute.NodeName);
      const second = add(QueryNodeData.Attribute.NodeName);
      query.selectedNode = first;
      query.removeNode(second);

      store.undo();

      expect(query.selectedNode.id).toBe(second.id);
      flush();
    }));

    it('goes to the node that changed', fakeAsync(() => {
      const first = add(QueryNodeData.Attribute.NodeName);
      add(QueryNodeData.Attribute.NodeName);
      first.setAttribute('name', 'name');
      query.selectedNode = entity();

      store.undo();

      expect(query.selectedNode.id).toBe(first.id);
      flush();
    }));

    it('goes to what was beside a node that is gone', fakeAsync(() => {
      const first = add(QueryNodeData.Attribute.NodeName);
      add(QueryNodeData.Attribute.NodeName);

      store.undo();

      expect(query.selectedNode.id).toBe(first.id);
      flush();
    }));

    it('keeps the nodes open or closed as the user left them', fakeAsync(() => {
      const filter = add(QueryNodeData.Filter.NodeName);
      add(QueryNodeData.Attribute.NodeName);
      query.toggleNode(filter);
      expect(filter.isExpanded).toBe(false);

      store.undo();

      const same = entity().next!;
      expect(same.id).toBe(filter.id);
      expect(same.isExpanded).toBe(false);
      expect(same.next!.visible).toBe(false);
      flush();
    }));
  });

  describe('reset', () => {
    it('returns the query to a fetch with an empty entity, and can be undone', fakeAsync(() => {
      const attribute = add(QueryNodeData.Attribute.NodeName);
      attribute.setAttribute('name', 'name');
      add(QueryNodeData.Filter.NodeName);
      const built = queryText();

      store.reset();

      expect(queryText()).toBe('<fetch top="10">\n  <entity />\n</fetch>');
      expect(query.selectedNode.tagName).toBe('entity');
      expect(query.isNewNode(query.selectedNode)).toBe(true);

      store.undo();
      expect(queryText()).toBe(built);
      flush();
    }));

    it('is not a step when the query is the initial one', fakeAsync(() => {
      const state = store.state;

      store.reset();

      expect(store.canUndo).toBe(false);
      expect(store.state.epoch).toBe(state.epoch);
      flush();
    }));
  });
});
