/** Actions that change what nodes the query has and where they are. */
import { ActionCase } from '../action-types';
import { HISTORY_SELECTION, STALE_SELECTION } from './quirks';
import { accountQuery, attr, condition, el, entity, fetch, filter, link, off, offBlock, value } from './rendered-xml';

const name = attr('name');
const revenue = attr('revenue');
const tags = attr('tags');
const three = accountQuery(name, revenue, tags);
const nameIsA = condition('attribute="name" operator="eq" value="a"');
const revenueIsSet = condition('attribute="revenue" operator="not-null"');
const contactLink = 'name="contact" from="contactid" to="primarycontactid"';
const initial = '<fetch top="10"><entity /></fetch>';

const oneValue = accountQuery(filter(condition('attribute="name" operator="in"', value('a'))));

// There is one of each, so there is no copy to make
const notDuplicated = (paths: string[]): ActionCase[] => paths.map(path => ({
  name: `does not duplicate ${path}`,
  xml: oneValue,
  before: [{ select: path }],
  action: { duplicate: path },
  expected: { xml: oneValue, selected: path },
  undo: [],
}));

export const structureCases: ActionCase[] = [
  // ---- Add ----
  {
    name: 'adds an entity to the fetch',
    xml: fetch(),
    action: { add: 'entity', to: 'fetch' },
    expected: { xml: fetch(entity('')), selected: 'entity' },
    undo: ['fetch'],
  },
  {
    name: 'adds an attribute to the entity',
    xml: accountQuery(),
    action: { add: 'attribute', to: 'entity' },
    expected: { xml: accountQuery(attr('')), selected: 'entity/attribute' },
    undo: ['entity'],
  },
  {
    name: 'adds a filter with its first condition and selects the condition, in one step',
    xml: accountQuery(),
    action: { add: 'filter', to: 'entity' },
    expected: { xml: accountQuery(filter(condition('operator="eq"'))), selected: 'entity/filter/condition' },
    undo: ['entity'],
    redo: ['entity/filter'],
    quirk: HISTORY_SELECTION,
  },
  {
    name: 'adds a link to the entity',
    xml: accountQuery(),
    action: { add: 'link-entity', to: 'entity' },
    expected: { xml: accountQuery(link('')), selected: 'entity/link-entity' },
    undo: ['entity'],
  },
  {
    name: 'adds an order above the attributes',
    xml: accountQuery(name),
    action: { add: 'order', to: 'entity' },
    expected: { xml: accountQuery(el('order'), name), selected: 'entity/order' },
    undo: ['entity'],
  },
  {
    name: 'adds a condition after the other conditions of the filter',
    xml: accountQuery(filter(nameIsA)),
    action: { add: 'condition', to: 'entity/filter' },
    expected: { xml: accountQuery(filter(nameIsA, condition('operator="eq"'))), selected: 'entity/filter/condition[1]' },
    undo: ['entity/filter/condition'],
    quirk: HISTORY_SELECTION,
  },
  {
    name: 'adds a filter inside a filter',
    xml: accountQuery(filter(nameIsA)),
    action: { add: 'filter', to: 'entity/filter' },
    expected: { xml: accountQuery(filter(nameIsA, filter(condition('operator="eq"')))), selected: 'entity/filter/filter/condition' },
    undo: ['entity/filter/condition'],
    redo: ['entity/filter/filter'],
    quirk: HISTORY_SELECTION,
  },
  {
    name: 'gives a link added to a filter the type any',
    xml: accountQuery(filter(nameIsA)),
    action: { add: 'link-entity', to: 'entity/filter' },
    expected: { xml: accountQuery(filter(nameIsA, link('link-type="any"'))), selected: 'entity/filter/link-entity' },
    undo: ['entity/filter/condition'],
    quirk: HISTORY_SELECTION,
  },
  {
    name: 'adds an attribute to a link',
    xml: accountQuery(link(contactLink)),
    action: { add: 'attribute', to: 'entity/link-entity' },
    expected: { xml: accountQuery(link(contactLink, attr(''))), selected: 'entity/link-entity/attribute' },
    undo: ['entity/link-entity'],
  },
  {
    name: 'adds a value to a condition with a list',
    xml: accountQuery(filter(condition('attribute="name" operator="in"', value('a')))),
    action: { add: 'value', to: 'entity/filter/condition' },
    expected: { xml: accountQuery(filter(condition('attribute="name" operator="in"', value('a'), value()))), selected: 'entity/filter/condition/value[1]' },
    undo: ['entity/filter/condition/value'],
    quirk: HISTORY_SELECTION,
  },
  {
    name: 'adds another node of the same type from the form',
    xml: accountQuery(name, revenue),
    action: { addAnother: 'entity/attribute' },
    expected: { xml: accountQuery(name, revenue, attr('')), selected: 'entity/attribute[2]' },
    before: [{ select: 'entity/attribute' }],
    undo: ['entity/attribute[1]'],
    quirk: HISTORY_SELECTION,
  },
  {
    name: 'adds another node of the same type from the row, from another selection',
    xml: accountQuery(filter(nameIsA)),
    action: { addAnother: 'entity/filter/condition', via: 'row' },
    expected: { xml: accountQuery(filter(nameIsA, condition('operator="eq"'))), selected: 'entity/filter/condition[1]' },
    undo: ['entity/filter/condition'],
    quirk: HISTORY_SELECTION,
  },

  // ---- Delete ----
  {
    name: 'deletes with the button of the form and selects the previous sibling',
    xml: three,
    before: [{ select: 'entity/attribute[1]' }],
    action: { remove: 'entity/attribute[1]', via: 'form' },
    expected: { xml: accountQuery(name, tags), selected: 'entity/attribute' },
    undo: ['entity/attribute[1]'],
  },
  {
    name: 'deletes with the Delete key and selects the next sibling',
    xml: three,
    before: [{ select: 'entity/attribute[1]' }],
    action: { remove: 'entity/attribute[1]', via: 'delete-key' },
    expected: { xml: accountQuery(name, tags), selected: 'entity/attribute[1]' },
    undo: ['entity/attribute[1]'],
    redo: ['entity/attribute'],
    quirk: 'PER-260: the Delete key selects the next sibling, the buttons the previous one. Redo of the key delete selects the previous one too.',
  },
  {
    name: 'deletes the selected node with the button of its row and selects the previous sibling',
    xml: three,
    before: [{ select: 'entity/attribute[1]' }],
    action: { remove: 'entity/attribute[1]', via: 'row' },
    expected: { xml: accountQuery(name, tags), selected: 'entity/attribute' },
    undo: ['entity/attribute[1]'],
  },
  {
    name: 'keeps the selection when the row button deletes another node',
    xml: three,
    before: [{ select: 'entity/attribute[2]' }],
    action: { remove: 'entity/attribute[1]', via: 'row' },
    expected: { xml: accountQuery(name, tags), selected: 'entity/attribute[1]' },
    undo: ['entity/attribute[1]'],
    redo: ['entity/attribute'],
    quirk: HISTORY_SELECTION,
  },
  {
    name: 'deletes a first child and selects the parent',
    xml: accountQuery(name),
    before: [{ select: 'entity/attribute' }],
    action: { remove: 'entity/attribute', via: 'form' },
    expected: { xml: accountQuery(), selected: 'entity' },
    undo: ['entity/attribute'],
  },
  {
    name: 'deletes a filter with its conditions in one step',
    xml: accountQuery(name, filter(nameIsA, revenueIsSet)),
    before: [{ select: 'entity/filter' }],
    action: { remove: 'entity/filter', via: 'form' },
    expected: { xml: accountQuery(name), selected: 'entity/attribute' },
    undo: ['entity/filter'],
  },
  {
    name: 'deletes the entity with everything in it',
    xml: accountQuery(name),
    before: [{ select: 'entity' }],
    action: { remove: 'entity', via: 'form' },
    expected: { xml: fetch(), selected: 'fetch' },
    undo: ['entity'],
  },
  {
    name: 'deletes a value of a condition',
    xml: accountQuery(filter(condition('attribute="name" operator="in"', value('a'), value('b')))),
    before: [{ select: 'entity/filter/condition/value[1]' }],
    action: { remove: 'entity/filter/condition/value[1]', via: 'form' },
    expected: { xml: accountQuery(filter(condition('attribute="name" operator="in"', value('a')))), selected: 'entity/filter/condition/value' },
    undo: ['entity/filter/condition/value[1]'],
  },

  // ---- Duplicate and move ----
  {
    name: 'duplicates a node right under itself and selects the copy',
    xml: three,
    action: { duplicate: 'entity/attribute' },
    expected: { xml: accountQuery(name, name, revenue, tags), selected: 'entity/attribute[1]' },
    before: [{ select: 'entity/attribute' }],
    undo: ['entity/attribute'],
  },
  {
    name: 'duplicates a filter with its conditions in one step',
    xml: accountQuery(filter(nameIsA, revenueIsSet)),
    before: [{ select: 'entity/filter' }],
    action: { duplicate: 'entity/filter' },
    expected: { xml: accountQuery(filter(nameIsA, revenueIsSet), filter(nameIsA, revenueIsSet)), selected: 'entity/filter[1]' },
    undo: ['entity/filter'],
  },
  {
    name: 'moves a node up and keeps it selected',
    xml: three,
    before: [{ select: 'entity/attribute[1]' }],
    action: { move: 'entity/attribute[1]', by: -1 },
    expected: { xml: accountQuery(revenue, name, tags), selected: 'entity/attribute' },
    undo: ['entity'],
    quirk: STALE_SELECTION,
  },
  {
    name: 'moves a node down among its siblings of the same type, with its subtree',
    xml: accountQuery(filter(nameIsA), filter(revenueIsSet)),
    before: [{ select: 'entity/filter' }],
    action: { move: 'entity/filter', by: 1 },
    expected: { xml: accountQuery(filter(revenueIsSet), filter(nameIsA)), selected: 'entity/filter[1]' },
    undo: ['entity'],
    quirk: STALE_SELECTION,
  },
  {
    name: 'does nothing when the first node is moved up',
    xml: three,
    before: [{ select: 'entity/attribute' }],
    action: { move: 'entity/attribute', by: -1 },
    expected: { xml: three, selected: 'entity/attribute' },
    undo: [],
  },

  {
    name: 'duplicates a link with everything in it and its alias',
    xml: accountQuery(link(`${contactLink} alias="c"`, attr('fullname'), filter(condition('attribute="fullname" operator="null"')))),
    before: [{ select: 'entity/link-entity' }],
    action: { duplicate: 'entity/link-entity' },
    expected: {
      xml: accountQuery(
        link(`${contactLink} alias="c"`, attr('fullname'), filter(condition('attribute="fullname" operator="null"'))),
        link(`${contactLink} alias="c"`, attr('fullname'), filter(condition('attribute="fullname" operator="null"')))),
      selected: 'entity/link-entity[1]',
    },
    undo: ['entity/link-entity'],
  },
  {
    name: 'duplicates a turned-off node as turned off',
    xml: accountQuery(off(name)),
    before: [{ select: 'entity/attribute' }],
    action: { duplicate: 'entity/attribute' },
    expected: { xml: accountQuery(off(name), off(name)), selected: 'entity/attribute[1]' },
    undo: ['entity/attribute'],
  },
  {
    name: 'duplicates a node with its comment',
    xml: accountQuery('<!-- kept -->', name),
    before: [{ select: 'entity/attribute' }],
    action: { duplicate: 'entity/attribute' },
    expected: { xml: accountQuery('<!-- kept -->', name, '<!-- kept -->', name), selected: 'entity/attribute[1]' },
    undo: ['entity/attribute'],
  },
  ...notDuplicated(['fetch', 'entity', 'entity/filter/condition/value']),
  {
    name: 'moves a link with everything in it',
    xml: accountQuery(link(contactLink, attr('fullname')), link('name="lead"')),
    before: [{ select: 'entity/link-entity[1]' }],
    action: { move: 'entity/link-entity[1]', by: -1 },
    expected: { xml: accountQuery(link('name="lead"'), link(contactLink, attr('fullname'))), selected: 'entity/link-entity' },
    undo: ['entity'],
    quirk: STALE_SELECTION,
  },
  {
    name: 'does nothing when the last node is moved down',
    xml: three,
    before: [{ select: 'entity/attribute[2]' }],
    action: { move: 'entity/attribute[2]', by: 1 },
    expected: { xml: three, selected: 'entity/attribute[2]' },
    undo: [],
  },
  {
    name: 'does not move a node past a node of another type',
    xml: accountQuery(name, link('name="lead"')),
    before: [{ select: 'entity/link-entity' }],
    action: { move: 'entity/link-entity', by: -1 },
    expected: { xml: accountQuery(name, link('name="lead"')), selected: 'entity/link-entity' },
    undo: [],
  },

  // ---- Turn off and on ----
  {
    name: 'turns a node off from the form and keeps it selected',
    xml: three,
    before: [{ select: 'entity/attribute' }],
    action: { turnOff: 'entity/attribute' },
    expected: { xml: accountQuery(off(name), revenue, tags), selected: 'entity/attribute' },
    undo: ['entity/attribute'],
  },
  {
    name: 'turns a node off from its row and keeps the other selection',
    xml: three,
    before: [{ select: 'entity/attribute[2]' }],
    action: { turnOff: 'entity/attribute', via: 'row' },
    expected: { xml: accountQuery(off(name), revenue, tags), selected: 'entity/attribute[2]' },
    undo: ['entity/attribute'],
    redo: ['entity/attribute'],
    quirk: HISTORY_SELECTION,
  },
  {
    name: 'turns a filter off with its conditions',
    xml: accountQuery(filter(nameIsA)),
    before: [{ select: 'entity/filter' }],
    action: { turnOff: 'entity/filter' },
    expected: { xml: accountQuery(offBlock(filter(nameIsA))), selected: 'entity/filter' },
    undo: ['entity/filter'],
  },
  {
    name: 'turns a node on from the form',
    xml: accountQuery(off(name), revenue),
    before: [{ select: 'entity/attribute' }],
    action: { turnOn: 'entity/attribute' },
    expected: { xml: accountQuery(name, revenue), selected: 'entity/attribute' },
    undo: ['entity/attribute'],
  },
  {
    name: 'turns a node on from the mark in its row',
    xml: accountQuery(off(name), revenue),
    before: [{ select: 'entity/attribute[1]' }],
    action: { turnOn: 'entity/attribute', via: 'row' },
    expected: { xml: accountQuery(name, revenue), selected: 'entity/attribute[1]' },
    undo: ['entity/attribute'],
    redo: ['entity/attribute'],
    quirk: HISTORY_SELECTION,
  },

  // ---- Parse and reset ----
  {
    name: 'replaces the query with Parse in one step and keeps the selection by place',
    xml: three,
    before: [{ select: 'entity/attribute[1]' }],
    action: { parse: accountQuery(tags, name) },
    expected: { xml: accountQuery(tags, name), selected: 'entity/attribute[1]' },
    undo: ['entity'],
    quirk: STALE_SELECTION,
  },
  {
    name: 'makes no step for a Parse of the same query',
    xml: three,
    before: [{ select: 'entity/attribute[1]' }],
    action: { parse: three },
    expected: { xml: three, selected: 'entity/attribute[1]' },
    undo: [],
  },
  {
    name: 'resets to a new query in one step and selects its entity',
    xml: accountQuery(name, filter(nameIsA)),
    before: [{ select: 'entity/filter/condition' }],
    action: { reset: true },
    expected: { xml: initial, selected: 'entity' },
    undo: ['entity/filter/condition'],
  },
  {
    name: 'makes no step for Reset of a new query',
    xml: initial,
    before: [{ select: 'entity' }],
    action: { reset: true },
    expected: { xml: initial, selected: 'entity' },
    undo: [],
  },
];
