import { TestBed, fakeAsync } from '@angular/core/testing';
import { setOperator } from '../../core/condition-commands';
import { ActionDriver } from '../../parity/action-driver';
import { Action } from '../../parity/action-types';
import { DriverOptions } from '../../parity/builder-driver';
import { accountQuery, condition, filter, value } from '../../parity/cases/rendered-xml';
import { AttributeEntityService } from '../../services/entity-services/attribute-entity.service';
import { QueryStore } from '../../store/query-store';

// PER-250: the condition form and its value forms write with commands and follow the store
describe('condition form on the query store', () => {
  const CONDITION = 'entity/filter/condition';
  const where = (attributes: string, ...values: string[]) =>
    accountQuery(filter(condition(attributes, ...values.map(text => value(text)))));
  const IN = where('attribute="name" operator="in"', 'a', 'b');
  const EQUAL = where('attribute="name" operator="eq" value="a"');

  function start(xml: string, options?: DriverOptions): ActionDriver {
    const driver = ActionDriver.start(options);
    driver.load(xml);
    driver.perform({ select: CONDITION });
    return driver;
  }

  const input = (id: string) => document.querySelector<HTMLInputElement>(`#${id}`);

  const oneStep: [string, string, Action, string][] = [
    ['another column picked over a filled In', IN,
      { pick: 'attribute', on: CONDITION, option: 'revenue' }, where('attribute="revenue" operator="eq"')],
    ['the column cleared with its button', IN, { clear: 'attribute', on: CONDITION }, where('operator="eq"')],
    ['another operator', IN, { pick: 'operator', on: CONDITION, option: 'eq' }, where('attribute="name" operator="eq"')],
    ['Value switched to Column', EQUAL, { compareWith: 'column', on: CONDITION }, where('attribute="name" operator="eq"')]
  ];

  for (const [name, xml, action, expected] of oneStep) {
    it(`makes one Undo step of ${name}`, fakeAsync(() => {
      const driver = start(xml);

      driver.perform(action);
      expect(driver.state().xml).toBe(expected);
      driver.undo();

      expect(driver.state().xml).toBe(xml);
      driver.destroy();
    }));
  }

  // PER-271: the clear button of a field of Between
  for (const [id, label, typed, cleared] of [
    ['multi-value-first', 'From', ['555', '9'], ['', '9']],
    ['multi-value-second', 'To', ['1', '555'], ['1', '']]
  ] as const) {
    it(`makes the clear button of ${label} an Undo step of its own, after the typing`, fakeAsync(() => {
      // The field keeps the node of an emptied value, which renders with a closing tag
      const between = (values: readonly string[]) =>
        where('attribute="name" operator="between"', ...values).replace('<value />', '<value></value>');
      const driver = start(between(['1', '9']));
      const field = input(id)!;

      driver['type'](field, '555');
      expect(driver.state().xml).toBe(between(typed));

      // A press as the mouse makes it: the button takes the focus, unless its mousedown is cancelled
      driver['press'](document.querySelector<HTMLElement>(`button[aria-label="Clear ${label}"]`)!);
      expect(driver.state().xml).toBe(between(cleared));
      expect(document.activeElement).toBe(field);

      driver.undo();
      expect(driver.state().xml).toBe(between(typed));
      driver.undo();
      expect(driver.state().xml).toBe(between(['1', '9']));
      driver.destroy();
    }));
  }

  it('resets the operator and the value when the column is erased with the keyboard', fakeAsync(() => {
    const driver = start(IN);

    driver.perform({ write: 'attribute', on: CONDITION, text: '' });

    expect(driver.state().xml).toBe(where('operator="eq"'));
    driver.destroy();
  }));

  it('resets the operator and the value when a column is typed while the columns are not loaded', fakeAsync(() => {
    const driver = start(IN, { server: { columns: 'wait' } });

    driver.perform({ write: 'attribute', on: CONDITION, text: 'revenue' });

    expect(driver.state().xml).toBe(where('attribute="revenue" operator="eq"'));
    driver.destroy();
  }));

  it('shows the fields of an operator that a command set', fakeAsync(() => {
    const driver = start(EQUAL);
    const store = TestBed.inject(QueryStore);
    const id = driver.builder.node(CONDITION).id;

    store.dispatch(setOperator(id, 'between'));
    driver.perform({ select: CONDITION });

    expect(document.querySelector('[id$="-operator"]')!.textContent).toMatch(/between/i);
    expect(input('multi-value-first')).not.toBeNull();
    expect(input('string-value')).toBeNull();

    store.dispatch(setOperator(id, 'like'));
    driver.perform({ select: CONDITION });

    expect(input('multi-value-first')).toBeNull();
    expect(input('string-value')).not.toBeNull();
    expect(input('string-value')!.value).toBe('');
    driver.destroy();
  }));

  it('does not load the columns again when a value is edited', fakeAsync(() => {
    const driver = start(EQUAL);
    const load = vi.spyOn(TestBed.inject(AttributeEntityService), 'getAttributes');

    driver.perform({ write: 'value', on: CONDITION, text: 'abc' });

    expect(load).not.toHaveBeenCalled();
    driver.destroy();
  }));

  it('empties the field and says so when every typed value is in the list', fakeAsync(() => {
    const driver = start(IN);

    driver.perform({ addValues: 'B, a', on: CONDITION });

    expect(input('multi-values')!.value).toBe('');
    expect(document.querySelector('app-multi-value-form')!.textContent).toContain('Nothing added: 2 already in the list');
    expect(driver.state().xml).toBe(IN);
    driver.destroy();
  }));
});
