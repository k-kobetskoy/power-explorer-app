import { TestBed } from '@angular/core/testing';
import { provideQueryBuilderTesting } from '../services/query-builder-test-providers';
import { TestQuery, testQuery } from '../services/query-testing';
import { queryText } from '../services/query-model-testing';
import { parse } from './parse';
import { changeColumns } from './structure-commands';

const XML = '<fetch><entity name="account">'
  + '<attribute name="Name" />'
  + '<attribute name="revenue" alias="total" />'
  + '\n<!-- the old number -->\n<attribute name="accountnumber" />'
  + '<attribute name="revenue" alias="again" />'
  + '<attribute />'
  + '<filter><condition attribute="name" operator="not-null" /></filter>'
  + '</entity></fetch>';

describe('changeColumns', () => {
  let query: TestQuery;

  const entityId = (): string => query.root.children[0].id;
  const change = (add: string[], remove: string[]): void => query.store.dispatch(changeColumns(entityId(), { add, remove }));
  const columns = (): (string | undefined)[] => query.root.children[0].children
    .filter(node => node.tagName === 'attribute')
    .map(node => node.value('name'));

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [...provideQueryBuilderTesting()] });
    query = testQuery();
    let next = 0;
    const parsed = parse(XML, { newId: () => `parsed-${next++}` });
    if ('errors' in parsed) throw new Error(parsed.errors[0].message);
    query.store.replaceTree(parsed.tree);
    // A turned-off column, as the eye of the tree makes it
    query.setDisabled(query.root.children[0].children[0], true);
  });

  it('adds columns after the ones that are there and removes others in one Undo step', () => {
    const before = queryText();

    change(['address1_city', 'websiteurl'], ['accountnumber']);

    expect(columns()).toEqual(['Name', 'revenue', 'revenue', undefined, 'address1_city', 'websiteurl']);
    query.store.undo();
    expect(queryText()).toBe(before);
  });

  it('removes every node of a column that is there more than once', () => {
    change([], ['REVENUE']);

    expect(columns()).toEqual(['Name', 'accountnumber', undefined]);
  });

  it('keeps the other nodes as they are: turned off, with an alias, without a name', () => {
    const kept = query.root.children[0].children.filter(node => node.value('name') !== 'accountnumber').map(node => node.model);

    change(['telephone1'], ['accountnumber']);

    const after = query.root.children[0].children.map(node => node.model);
    for (const node of kept) expect(after).toContain(node);
  });

  it('removes a turned-off column and a column with a comment', () => {
    change([], ['name', 'accountnumber']);

    expect(columns()).toEqual(['revenue', 'revenue', undefined]);
    expect(queryText()).not.toContain('the old number');
  });

  it('adds no column that is there already, in any case, and none twice', () => {
    change(['NAME', 'telephone1', 'Telephone1', ''], []);

    expect(columns()).toEqual(['Name', 'revenue', 'accountnumber', 'revenue', undefined, 'telephone1']);
  });

  it('changes nothing and makes no Undo step when there is nothing to do', () => {
    const state = query.state;
    const canUndo = query.store.canUndo;

    change([], []);
    change(['name'], ['gone', '']);
    query.store.dispatch(changeColumns('gone', { add: ['telephone1'], remove: [] }));

    expect(query.state).toBe(state);
    expect(query.store.canUndo).toBe(canUndo);
  });

  it('keeps the selection on the entity and opens it', () => {
    query.selectedNode = query.root.children[0];
    query.toggleNode(query.root.children[0]);

    change(['telephone1'], ['accountnumber']);

    expect(query.selectedNode.id).toBe(entityId());
    expect(query.root.children[0].isExpanded).toBe(true);
  });
});
