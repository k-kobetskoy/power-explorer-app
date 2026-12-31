/** Undo, Redo and reset of the query store. */
import { TestBed, fakeAsync, flush } from '@angular/core/testing';
import { Command } from '../core/command';
import { setAttribute } from '../core/field-commands';
import { pickRelation } from '../core/link-commands';
import { createNode } from '../core/model-node';
import { QueryNodeData } from '../models/constants/query-node-data';
import { provideQueryBuilderTesting } from '../services/query-builder-test-providers';
import { queryText } from '../services/query-model-testing';
import { TestNode, TestQuery, testQuery } from '../services/query-testing';
import { HISTORY_LIMIT } from './query-history';
import { QueryStore } from './query-store';

describe('History of the query store', () => {
  let query: TestQuery;
  let store: QueryStore;

  const entity = () => query.root.next!;
  const add = (label: string) => query.addNode(label, entity());
  const nameOf = (node: TestNode) => node.value('name');

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: provideQueryBuilderTesting() });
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

    // Sent the way a form sends it
    const write = (name: string, value: string) => store.dispatch(setAttribute(attribute.id, name, value), { epoch: store.state.epoch });

    it('takes in what the field writes when it is left', fakeAsync(() => {
      input.focus();
      type('a');
      // As the group around a pair does, which hears the focus leave after the field
      input.addEventListener('focusout', () => write('alias', 'left'), { once: true });
      input.blur();

      store.undo();

      expect(entity().next!.attributes.length).toBe(0);
      flush();
    }));

    it('takes in one write that is not typing, and no second one', fakeAsync(() => {
      input.focus();
      type('a');
      write('name', 'picked');
      write('name', 'picked again');

      store.undo();

      expect(nameOf(entity().next!)).toBe('picked');
      store.undo();
      expect(entity().next!.attributes.length).toBe(0);
      flush();
    }));

    it('does not take in a command on the structure', fakeAsync(() => {
      input.focus();
      type('a');
      add(QueryNodeData.Order.NodeName);

      store.undo();

      expect(entity().next!.id).toBe(attribute.id);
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
    const selected = () => query.selectedNode.id;
    const select = (node: TestNode) => query.selectedNode = node;

    it('goes on Undo to the node selected before the action, not to the one that comes back', fakeAsync(() => {
      const first = add(QueryNodeData.Attribute.NodeName);
      const second = add(QueryNodeData.Attribute.NodeName);
      select(first);
      query.removeNode(second);

      store.undo();

      expect(selected()).toBe(first.id);
      flush();
    }));

    it('takes in a move to another node between two actions', fakeAsync(() => {
      const first = add(QueryNodeData.Attribute.NodeName);
      add(QueryNodeData.Attribute.NodeName);
      select(entity());
      first.setAttribute('name', 'name');

      store.undo();

      expect(selected()).toBe(entity().id);
      flush();
    }));

    it('goes on Redo to the node selected after the action, wherever the user went before Undo', fakeAsync(() => {
      const attribute = add(QueryNodeData.Attribute.NodeName);
      select(entity());

      store.undo();
      store.redo();

      expect(selected()).toBe(attribute.id);
      flush();
    }));

    it('keeps the selection of each step over several Undo and Redo in a row', fakeAsync(() => {
      const first = add(QueryNodeData.Attribute.NodeName);
      select(entity());
      const second = add(QueryNodeData.Attribute.NodeName);
      select(first);
      first.setAttribute('name', 'name');
      const states: string[] = [];
      const press = (move: () => void) => {
        move();
        states.push(selected());
      };

      select(entity());
      press(() => store.undo());
      press(() => store.undo());
      press(() => store.undo());
      press(() => store.redo());
      press(() => store.redo());
      press(() => store.redo());

      // Undo: before the rename, before the second add, before the first add. Redo: after each of them
      const start = entity().id;
      expect(states).toEqual([first.id, start, start, first.id, second.id, first.id]);
      flush();
    }));

    it('goes back to the node selected before a Parse', fakeAsync(() => {
      add(QueryNodeData.Attribute.NodeName);
      select(entity());
      const before = entity().id;
      store.replaceTree(createNode('other', 'fetch', { children: [createNode('other-entity', 'entity')] }));

      store.undo();

      expect(selected()).toBe(before);
      flush();
    }));

    it('takes the selection of one typed word from its start and from its end', fakeAsync(() => {
      const input = document.body.appendChild(document.createElement('input'));
      const attribute = add(QueryNodeData.Attribute.NodeName);
      const type = (text: string) => {
        input.addEventListener('input', () => store.dispatch(setAttribute(attribute.id, 'name', text)), { once: true });
        input.dispatchEvent(new Event('input', { bubbles: true }));
      };
      input.focus();
      type('n');
      select(entity());
      type('na');

      store.undo();
      expect(selected()).toBe(attribute.id);
      store.redo();
      expect(selected()).toBe(entity().id);

      input.remove();
      flush();
    }));

    it('opens the closed branches above the node it selects, and no other', fakeAsync(() => {
      const kept = add(QueryNodeData.Filter.NodeName);
      const other = add(QueryNodeData.Filter.NodeName);
      const condition = kept.next!;
      select(condition);
      condition.setAttribute('attribute', 'name');
      query.toggleNode(kept);
      query.toggleNode(other);

      store.undo();

      expect(selected()).toBe(condition.id);
      expect(store.state.collapsedIds.has(kept.id)).toBe(false);
      expect(store.state.collapsedIds.has(other.id)).toBe(true);
      flush();
    }));

    it('brings a node back on Undo open or closed as it was right before the action', fakeAsync(() => {
      const filter = add(QueryNodeData.Filter.NodeName);
      query.toggleNode(filter);
      select(entity());
      query.removeNode(filter);

      store.undo();

      expect(store.state.collapsedIds.has(filter.id)).toBe(true);
      flush();
    }));

    it('brings a node back on Redo open or closed as the user left it', fakeAsync(() => {
      const filter = add(QueryNodeData.Filter.NodeName);
      select(filter);
      query.duplicateNode(filter);
      const copy = query.selectedNode;
      query.toggleNode(copy);

      store.undo();
      store.redo();

      expect(selected()).toBe(copy.id);
      expect(store.state.collapsedIds.has(copy.id)).toBe(true);
      flush();
    }));

    it('keeps the nodes open or closed as the user left them', fakeAsync(() => {
      const filter = add(QueryNodeData.Filter.NodeName);
      select(entity());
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

  describe('a change that leaves the query as it was', () => {
    it('is not a step and keeps Redo: two equal nodes that swap places', fakeAsync(() => {
      const first = add(QueryNodeData.Attribute.NodeName);
      add(QueryNodeData.Attribute.NodeName);
      add(QueryNodeData.Order.NodeName);
      store.undo();
      let undone = 0;

      query.moveNode(first, 1);

      expect(store.canRedo).toBe(true);
      while (store.canUndo) {
        store.undo();
        undone++;
      }
      expect(undone).toBe(2);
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
