/** The fields of a filter and of an order. */
import { ActionCase, Field } from '../action-types';
import { accountQuery, condition, el, entity, link, order } from './rendered-xml';

const FILTER = 'entity/filter';
const ORDER = 'entity/order';
const nameIsA = condition('attribute="name" operator="eq" value="a"');
const filtered = (attributes: string): string => accountQuery(el('filter', attributes, nameIsA));
const ordered = (attributes: string): string => accountQuery(order(attributes));

const change = (name: string, at: string, xml: string, action: ActionCase['action'], expected: string): ActionCase => ({
  name,
  xml,
  action,
  expected: { xml: expected, selected: at },
  undo: [at],
});

const check = (name: string, field: Field, from: string, to: string): ActionCase =>
  change(name, FILTER, filtered(from), { check: field, on: FILTER }, filtered(to));

const contactLink = link('name="contact" from="contactid" to="primarycontactid" alias="c"');
const sum = el('attribute', 'name="revenue" alias="total" aggregate="sum"');
const aggregate = (...children: string[]): string => el('fetch', 'aggregate="true"', entity('account', ...children));

export const filterOrderCases: ActionCase[] = [
  // ---- Filter ----
  change('picks the type of the filter', FILTER, filtered(''), { pick: 'type', on: FILTER, option: 'or' }, filtered('type="or"')),
  change('picks the hint of the filter', FILTER, filtered('type="or"'), { pick: 'hint', on: FILTER, option: 'union' }, filtered('type="or" hint="union"')),
  check('turns quick find on', 'isquickfindfields', '', 'isquickfindfields="true"'),
  check('turns quick find off', 'isquickfindfields', 'isquickfindfields="true"', ''),
  check('turns quick find off together with its override', 'isquickfindfields',
    'isquickfindfields="true" overridequickfindrecordlimitenabled="true"', ''),
  check('applies the record limit', 'overridequickfindrecordlimitenabled',
    'isquickfindfields="true"', 'isquickfindfields="true" overridequickfindrecordlimitenabled="true"'),
  check('bypasses the record limit instead of applying it', 'overridequickfindrecordlimitdisabled',
    'isquickfindfields="true" overridequickfindrecordlimitenabled="true"', 'isquickfindfields="true" overridequickfindrecordlimitdisabled="true"'),

  // ---- Order ----
  change('writes the column of the order in one step', ORDER, accountQuery(el('order')), { write: 'attribute', on: ORDER, text: 'name' },
    ordered('attribute="name"')),
  change('picks the column of the order', ORDER, accountQuery(el('order')), { pick: 'attribute', on: ORDER, option: 'name' },
    ordered('attribute="name"')),
  change('clears the column of the order', ORDER, ordered('attribute="name"'), { clear: 'attribute', on: ORDER }, accountQuery(el('order'))),
  change('sorts descending', ORDER, ordered('attribute="name"'), { check: 'descending', on: ORDER }, ordered('attribute="name" descending="true"')),
  change('sorts ascending again', ORDER, ordered('attribute="name" descending="true"'), { check: 'descending', on: ORDER },
    ordered('attribute="name"')),
  change('picks the entity of the order column', ORDER, accountQuery(order('attribute="fullname"'), contactLink),
    { pick: 'entityname', on: ORDER, option: 'c' }, accountQuery(order('entityname="c" attribute="fullname"'), contactLink)),
  change('takes the column away when an alias is picked', ORDER, aggregate(order('attribute="name"'), sum),
    { pick: 'alias', on: ORDER, option: 'total' }, aggregate(order('alias="total"'), sum)),
  {
    name: 'takes the alias away when a column is written',
    xml: ordered('alias="total"'),
    action: { write: 'attribute', on: ORDER, text: 'name' },
    expected: { xml: ordered('attribute="name"'), selected: ORDER },
    // The first letter takes the alias away, and the word is still one step
    undo: [ORDER],
    quirk: 'D6',
  },
  {
    name: 'picks a column over an alias',
    xml: ordered('alias="total"'),
    action: { pick: 'attribute', on: ORDER, option: 'name' },
    expected: { xml: ordered('attribute="name"'), selected: ORDER },
    undo: [ORDER],
  },
];
