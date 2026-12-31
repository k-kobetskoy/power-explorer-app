/** What the builder promises as a whole (PER-7), with the real tree, forms and XML editor. */
import { TestBed, fakeAsync } from '@angular/core/testing';
import { attributeValue } from '../core/model-node';
import { indexOf } from '../core/tree-index';
import { QueryStore } from '../store/query-store';
import { ActionDriver } from './action-driver';
import { expectSameAfterRoundTrip } from './round-trip-check';

const VALID = '<fetch top="5"><entity name="account"><attribute name="name" /><order attribute="name" /></entity></fetch>';

const INVALID = '<fetch top="0"><entity name="account"><attribute /><attribute name="nosuchcolumn" /><order />'
  + '<link-entity /><filter><condition /></filter></entity></fetch>';

/** The rows of INVALID that have an error, top to bottom. */
const INVALID_NODES = [
  'fetch', 'entity/order', 'entity/attribute', 'entity/attribute[1]', 'entity/link-entity', 'entity/filter/condition'
];

function markedRows(): number[] {
  return [...document.querySelectorAll('.tree-row')].flatMap((row, index) => row.querySelector('.error-icon') ? [index] : []);
}

describe('builder guarantees', () => {
  it('keeps special characters typed into the forms through XML and Parse', fakeAsync(() => {
    const text = `A & B <C> "D" 'E'`;
    const driver = ActionDriver.start();
    driver.load('<fetch><entity name="account"><filter><condition attribute="name" operator="eq" />'
      + '<condition attribute="name" operator="in"><value>a</value></condition></filter></entity></fetch>');
    const store = TestBed.inject(QueryStore);
    const typed = () => {
      const { nodes } = indexOf(store.state.tree);
      return [
        attributeValue(nodes.find(node => node.tag === 'condition')!, 'value'),
        attributeValue(nodes.find(node => node.tag === 'value')!, 'valuenodeinnertext')
      ];
    };

    driver.perform({ write: 'value', on: 'entity/filter/condition', text });
    driver.perform({ write: 'text', on: 'entity/filter/condition[1]/value', text });

    expect(typed()).toEqual([text, text]);
    expectSameAfterRoundTrip(store.state.tree);

    const tree = store.state.tree;
    driver.perform({ parse: driver.editorXml() });

    expect(store.state.tree).not.toBe(tree);
    expect(typed()).toEqual([text, text]);
    driver.destroy();
  }));

  it('leaves the tree and the editor text as they were when Parse fails', fakeAsync(() => {
    const driver = ActionDriver.start();
    driver.load(VALID);
    const store = TestBed.inject(QueryStore);
    const tree = store.state.tree;
    const rows = document.querySelectorAll('.tree-row').length;

    for (const broken of ['<fetch><entity name="contact"></fetch>', '<fetch><entity name="contact"><nope /></entity></fetch>']) {
      driver.perform({ parse: broken });

      expect(store.state.tree).toBe(tree);
      expect(document.querySelectorAll('.tree-row').length).toBe(rows);
      expect(driver.editorXml()).toBe(broken);
    }
    driver.destroy();
  }));

  it('marks every node that has an error, and Execute follows, over repeated Parse', fakeAsync(() => {
    const driver = ActionDriver.start();

    for (let round = 0; round < 2; round++) {
      driver.load(INVALID);

      expect(Object.keys(driver.builder.errors()).sort()).toEqual([...INVALID_NODES].sort());
      // Rows: fetch, entity, order, attribute, attribute, link-entity, filter, condition
      expect(markedRows()).toEqual([0, 2, 3, 4, 5, 7]);
      expect(driver.builder.canExecute()).toBe(false);

      driver.load(VALID);

      expect(markedRows()).toEqual([]);
      expect(driver.builder.canExecute()).toBe(true);
    }
    driver.destroy();
  }));
});
