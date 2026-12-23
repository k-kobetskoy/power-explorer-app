/** The store with the real forms, tree and XML editor: what one action costs and which Undo step it makes. */
import { TestBed, fakeAsync, tick } from '@angular/core/testing';
import { CodeEditorComponent } from '../code-editor/code-editor.component';
import { ActionDriver } from '../parity/action-driver';
import { Action } from '../parity/action-types';
import { NodePath } from '../parity/case-types';
import { QueryChecksService } from '../services/query-checks.service';
import { QueryStore } from './query-store';

const XML = '<fetch top="50"><entity name="account"><all-attributes /><attribute name="revenue" />'
  + '<order attribute="name" /><link-entity name="contact" from="contactid" to="primarycontactid"><attribute name="fullname" />'
  + '</link-entity><filter><condition attribute="name" operator="in"><value>a</value></condition>'
  + '<condition attribute="name" /></filter></entity></fetch>';

const PATHS: NodePath[] = [
  'fetch', 'entity', 'entity/all-attributes', 'entity/attribute', 'entity/order', 'entity/link-entity',
  'entity/link-entity/attribute', 'entity/filter', 'entity/filter/condition', 'entity/filter/condition/value', 'entity/filter/condition[1]'
];

const AGGREGATE = '<fetch aggregate="true"><entity name="account"><attribute name="revenue" aggregate="sum" alias="total" />'
  + '<attribute name="createdon" groupby="true" /><order alias="total" /></entity></fetch>';

const AGGREGATE_PATHS: NodePath[] = ['fetch', 'entity', 'entity/attribute', 'entity/attribute[1]', 'entity/order'];

const ATTRIBUTE = 'entity/attribute';

function start(xml = XML) {
  const driver = ActionDriver.start();
  driver.load(xml);
  return { driver, store: TestBed.inject(QueryStore) };
}

/** Types letter by letter and keeps the focus in the field. */
function type(selector: string, text: string): HTMLInputElement {
  const input = document.querySelector<HTMLInputElement>(selector)!;
  input.focus();
  for (let length = 1; length <= text.length; length++) {
    input.value = text.slice(0, length);
    input.dispatchEvent(new InputEvent('input', { bubbles: true }));
    tick(50);
  }
  return input;
}

/** As a mouse click: the button takes the focus. */
function click(selector: string): void {
  const button = document.querySelector<HTMLElement>(selector)!;
  button.focus();
  button.click();
  tick(50);
}

describe('QueryStore with the forms', () => {
  describe('one action', () => {
    const actions: [string, Action][] = [
      ['typing a letter', { write: 'alias', on: ATTRIBUTE, text: 'a' }],
      ['a pick', { pick: 'name', on: ATTRIBUTE, option: 'name' }],
      ['Parse', { parse: AGGREGATE }],
      ['Undo', { undo: true }],
      ['Add', { add: 'order', to: 'entity' }],
      ['Delete', { remove: ATTRIBUTE, via: 'row' }],
      ['Duplicate', { duplicate: ATTRIBUTE }],
      ['Move', { move: 'entity/filter/condition[1]', by: -1 }],
      ['Turn off', { turnOff: ATTRIBUTE }],
    ];

    for (const [name, action] of actions) {
      it(`makes one new tree, one render and one validation: ${name}`, fakeAsync(() => {
        const render = vi.spyOn(CodeEditorComponent.prototype as unknown as { renderFromTree(): void }, 'renderFromTree');
        const { driver, store } = start();
        driver.perform({ select: ATTRIBUTE });
        let trees = 0;
        let validations = 0;
        store.tree$.subscribe(() => trees++);
        TestBed.inject(QueryChecksService).checks$.subscribe(() => validations++);
        trees = validations = 0;
        render.mockClear();

        driver.perform(action);

        expect([trees, render.mock.calls.length, validations]).toEqual([1, 1, 1]);
        driver.destroy();
      }));
    }
  });

  describe('a form that opens after Undo', () => {
    for (const [name, xml, paths] of [['a query', XML, PATHS], ['an aggregate query', AGGREGATE, AGGREGATE_PATHS]] as const) {
      it(`writes nothing, so Redo stays: every node of ${name}`, fakeAsync(() => {
        const { driver, store } = start(xml);
        driver.perform({ add: 'order', to: 'entity' });
        driver.undo();

        for (const path of paths) {
          driver.perform({ select: path });
          const tree = store.state.tree;
          driver.redo();
          driver.perform({ select: path });
          driver.undo();

          expect([path, store.canRedo, store.state.tree === tree]).toEqual([path, true, true]);
        }
        driver.destroy();
      }));
    }

    it('is made anew for the same node, which is not new any more', fakeAsync(() => {
      const { driver } = start('<fetch><entity name="account" /></fetch>');
      driver.perform({ add: 'attribute', to: 'entity' });
      const input = () => document.querySelector('#attribute-alias');
      const shown = () => document.querySelector('app-attribute-form')!.textContent!.includes('is required');
      const first = input();
      expect(shown()).toBe(false);
      driver.perform({ turnOff: ATTRIBUTE });

      driver.undo();

      expect(input()).not.toBe(first);
      expect(shown()).toBe(true);
      driver.destroy();
    }));
  });

  describe('the steps of Undo', () => {
    const alias = () => document.querySelector<HTMLInputElement>('#attribute-alias')!.value;

    it('gives a clear button its own step, after typing in the field', fakeAsync(() => {
      const { driver } = start();
      driver.perform({ select: ATTRIBUTE });
      type('#attribute-alias', 'sum');
      // Draws the clear button
      driver.perform({ select: ATTRIBUTE });

      click('app-float-field:has(#attribute-alias) button[aria-label="Clear"]');
      driver.undo();

      expect(alias()).toBe('sum');
      driver.undo();
      expect(alias()).toBe('');
      driver.destroy();
    }));

    it('gives "Use alias" its own step, after typing in the field', fakeAsync(() => {
      const { driver } = start(AGGREGATE.replace(' alias="total" />', ' />'));
      driver.perform({ select: ATTRIBUTE });
      type('#attribute-alias', 'x');

      click('button[title^="Use "]');
      driver.undo();

      expect(alias()).toBe('x');
      driver.destroy();
    }));

    it('starts a new step when the user comes back to a field', fakeAsync(() => {
      const { driver } = start();
      driver.perform({ write: 'alias', on: ATTRIBUTE, text: 'one' });
      driver.perform({ write: 'alias', on: ATTRIBUTE, text: 'two' });

      driver.undo();

      expect(alias()).toBe('one');
      driver.destroy();
    }));

    it('keeps Redo through a Parse of the same text', fakeAsync(() => {
      const { driver, store } = start();
      driver.perform({ add: 'order', to: 'entity' });
      driver.undo();
      const before = driver.state().xml;

      driver.load(XML);

      expect(store.canRedo).toBe(true);
      driver.redo();
      expect(driver.state().xml).not.toBe(before);
      driver.destroy();
    }));
  });
});
