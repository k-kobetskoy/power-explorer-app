/** Which node is selected after a delete, a Parse and a collapse (PER-151), and after Undo and Redo. */
import { Action, ActionCase } from '../action-types';
import { accountQuery, attr, condition, entity, fetch, filter, link } from './rendered-xml';

const name = attr('name');
const revenue = attr('revenue');
const tags = attr('tags');
const nameIsA = condition('attribute="name" operator="eq" value="a"');
const revenueIsSet = condition('attribute="revenue" operator="not-null"');
const contactLink = 'name="contact" from="contactid" to="primarycontactid"';
const linked = accountQuery(name, link(contactLink, attr('fullname'), filter(condition('attribute="fullname" operator="null"'))), filter(nameIsA));
const nameInFilter = accountQuery(name, filter(nameIsA, revenueIsSet));

type TreeKey = Extract<Action, { treeKey: string }>['treeKey'];

// The keys move the selection only
const treeKeys = (moves: [TreeKey, string, string][]): ActionCase[] => moves.map(([treeKey, from, to]) => ({
  name: `goes from ${from} to ${to} with ${treeKey}`,
  xml: nameInFilter,
  before: [{ select: from }],
  action: { treeKey },
  expected: { xml: nameInFilter, selected: to },
  undo: [],
}));

export const selectionCases: ActionCase[] = [
  // ---- Delete ----
  {
    name: 'selects the previous sibling, not the last child of the node above',
    xml: linked,
    before: [{ select: 'entity/filter' }],
    action: { remove: 'entity/filter', via: 'form' },
    expected: {
      xml: accountQuery(name, link(contactLink, attr('fullname'), filter(condition('attribute="fullname" operator="null"')))),
      selected: 'entity/link-entity',
    },
    undo: ['entity/filter'],
  },
  {
    name: 'selects the previous sibling of a removed ancestor of the selected node',
    xml: accountQuery(filter(nameIsA), filter(revenueIsSet)),
    before: [{ select: 'entity/filter[1]/condition' }],
    action: { remove: 'entity/filter[1]', via: 'row' },
    expected: { xml: accountQuery(filter(nameIsA)), selected: 'entity/filter' },
    undo: ['entity/filter[1]/condition'],
  },
  {
    name: 'selects the previous sibling when the Delete key removes the last one',
    xml: accountQuery(name, revenue, tags),
    before: [{ select: 'entity/attribute[2]' }],
    action: { remove: 'entity/attribute[2]', via: 'delete-key' },
    expected: { xml: accountQuery(name, revenue), selected: 'entity/attribute[1]' },
    undo: ['entity/attribute[2]'],
  },
  {
    name: 'selects the parent when the Delete key removes an only child',
    xml: accountQuery(filter(nameIsA)),
    before: [{ select: 'entity/filter/condition' }],
    action: { remove: 'entity/filter/condition', via: 'delete-key' },
    expected: { xml: accountQuery(filter()), selected: 'entity/filter' },
    undo: ['entity/filter/condition'],
  },

  // ---- Parse ----
  {
    name: 'keeps the second of two equal nodes selected after Parse',
    xml: accountQuery(name, name),
    before: [{ select: 'entity/attribute[1]' }],
    action: { parse: accountQuery(revenue, tags) },
    expected: { xml: accountQuery(revenue, tags), selected: 'entity/attribute[1]' },
    undo: ['entity/attribute[1]'],
  },
  {
    name: 'keeps the fetch selected after Parse',
    xml: accountQuery(name),
    before: [{ select: 'fetch' }],
    action: { parse: accountQuery(revenue) },
    expected: { xml: accountQuery(revenue), selected: 'fetch' },
    undo: ['fetch'],
  },
  {
    name: 'selects the nearest ancestor when Parse takes the selected node away',
    xml: nameInFilter,
    before: [{ select: 'entity/filter/condition[1]' }],
    action: { parse: accountQuery(name, filter(nameIsA)) },
    expected: { xml: accountQuery(name, filter(nameIsA)), selected: 'entity/filter' },
    undo: ['entity/filter/condition[1]'],
  },
  {
    name: 'selects the entity when Parse takes a whole link away',
    xml: linked,
    before: [{ select: 'entity/link-entity/attribute' }],
    action: { parse: accountQuery(name) },
    expected: { xml: accountQuery(name), selected: 'entity' },
    undo: ['entity/link-entity/attribute'],
  },
  {
    name: 'selects the fetch when Parse takes the entity away',
    xml: accountQuery(name),
    before: [{ select: 'entity/attribute' }],
    action: { parse: fetch() },
    expected: { xml: fetch(), selected: 'fetch' },
    undo: ['entity/attribute'],
  },
  {
    name: 'keeps the place after Parse changes the entity',
    xml: accountQuery(name),
    before: [{ select: 'entity/attribute' }],
    action: { parse: fetch(entity('contact', attr('fullname'))) },
    expected: { xml: fetch(entity('contact', attr('fullname'))), selected: 'entity/attribute' },
    undo: ['entity/attribute'],
  },

  // ---- The view of the tree: no step of the history ----
  {
    name: 'selects a node without a step',
    xml: accountQuery(name, revenue),
    action: { select: 'entity/attribute[1]' },
    expected: { xml: accountQuery(name, revenue), selected: 'entity/attribute[1]' },
    undo: [],
  },
  {
    name: 'selects the collapsed node when the selection is inside it',
    xml: linked,
    before: [{ select: 'entity/link-entity/attribute' }],
    action: { toggle: 'entity/link-entity' },
    expected: { xml: linked, selected: 'entity/link-entity', collapsed: ['entity/link-entity'] },
    undo: [],
  },
  {
    name: 'selects the collapsed node when the selection is deeper inside it',
    xml: linked,
    before: [{ select: 'entity/link-entity/filter/condition' }],
    action: { toggle: 'entity/link-entity' },
    expected: { xml: linked, selected: 'entity/link-entity', collapsed: ['entity/link-entity'] },
    undo: [],
  },
  {
    name: 'keeps the selection when another branch collapses',
    xml: linked,
    before: [{ select: 'entity/attribute' }],
    action: { toggle: 'entity/link-entity' },
    expected: { xml: linked, selected: 'entity/attribute', collapsed: ['entity/link-entity'] },
    undo: [],
  },
  {
    name: 'keeps the selection when the selected node collapses and expands',
    xml: linked,
    before: [{ select: 'entity/filter' }, { toggle: 'entity/filter' }],
    action: { toggle: 'entity/filter' },
    expected: { xml: linked, selected: 'entity/filter' },
    undo: [],
  },
  {
    name: 'selects the nearest node that stays visible on Collapse all',
    xml: linked,
    before: [{ select: 'entity/link-entity/filter/condition' }],
    action: { collapseAll: true },
    expected: { xml: linked, selected: 'entity/link-entity', collapsed: ['entity/link-entity', 'entity/link-entity/filter', 'entity/filter'] },
    undo: [],
  },
  {
    name: 'keeps the selection on Expand all',
    xml: linked,
    before: [{ collapseAll: true }, { select: 'entity/filter' }],
    action: { expandAll: true },
    expected: { xml: linked, selected: 'entity/filter' },
    undo: [],
  },

  {
    name: 'leaves the selection on the collapsed node when it expands again',
    xml: linked,
    before: [{ select: 'entity/link-entity/attribute' }, { toggle: 'entity/link-entity' }],
    action: { toggle: 'entity/link-entity' },
    expected: { xml: linked, selected: 'entity/link-entity' },
    undo: [],
  },

  // ---- Keys of the tree ----
  ...treeKeys([
    ['ArrowDown', 'entity', 'entity/attribute'],
    ['ArrowUp', 'entity/attribute', 'entity'],
    ['Home', 'entity/filter', 'fetch'],
    ['End', 'fetch', 'entity/filter/condition[1]'],
    ['ArrowDown', 'entity/filter/condition[1]', 'entity/filter/condition[1]'],
    ['ArrowRight', 'entity', 'entity/attribute'],
    ['ArrowLeft', 'entity/filter/condition', 'entity/filter'],
  ]),
  {
    name: 'closes an open node with the left arrow',
    xml: nameInFilter,
    before: [{ select: 'entity/filter' }],
    action: { treeKey: 'ArrowLeft' },
    expected: { xml: nameInFilter, selected: 'entity/filter', collapsed: ['entity/filter'] },
    undo: [],
  },
  {
    name: 'opens a closed node with the right arrow',
    xml: nameInFilter,
    before: [{ select: 'entity/filter' }, { treeKey: 'ArrowLeft' }],
    action: { treeKey: 'ArrowRight' },
    expected: { xml: nameInFilter, selected: 'entity/filter' },
    undo: [],
  },
  {
    name: 'passes over what is inside a closed node with the down arrow',
    xml: accountQuery(filter(nameIsA), filter(revenueIsSet)),
    before: [{ toggle: 'entity/filter' }, { select: 'entity/filter' }],
    action: { treeKey: 'ArrowDown' },
    expected: { xml: accountQuery(filter(nameIsA), filter(revenueIsSet)), selected: 'entity/filter[1]', collapsed: ['entity/filter'] },
    undo: [],
  },

  // ---- Undo and Redo as actions ----
  {
    name: 'selects the restored node on Undo when it was selected before the delete',
    xml: accountQuery(name, revenue),
    before: [{ select: 'entity/attribute[1]' }, { remove: 'entity/attribute[1]', via: 'row' }],
    action: { undo: true },
    expected: { xml: accountQuery(name, revenue), selected: 'entity/attribute[1]' },
  },
  {
    name: 'does not select a restored node that was not selected before the delete',
    xml: accountQuery(name, revenue),
    before: [{ remove: 'entity/attribute[1]', via: 'row' }],
    action: { undo: true },
    expected: { xml: accountQuery(name, revenue), selected: 'entity' },
  },
  {
    name: 'selects on Redo what was selected right after the delete, wherever the user went before Undo',
    xml: accountQuery(name, revenue),
    before: [{ select: 'entity/attribute[1]' }, { remove: 'entity/attribute[1]', via: 'row' }, { select: 'fetch' }, { undo: true }],
    action: { redo: true },
    expected: { xml: accountQuery(name), selected: 'entity/attribute' },
  },
  {
    name: 'selects on Undo the node the user went to after the last change',
    xml: accountQuery(name, revenue),
    before: [{ add: 'order', to: 'entity' }, { select: 'entity/attribute[1]' }, { remove: 'entity/attribute', via: 'row' }],
    action: { undo: true },
    expected: { xml: accountQuery('<order />', name, revenue), selected: 'entity/attribute[1]' },
  },
  {
    name: 'does nothing on Redo after something new was done',
    xml: accountQuery(name),
    before: [{ duplicate: 'entity/attribute' }, { undo: true }, { add: 'order', to: 'entity' }],
    action: { redo: true },
    expected: { xml: accountQuery('<order />', name), selected: 'entity/order' },
  },
  {
    name: 'keeps a node closed over Undo',
    xml: nameInFilter,
    before: [{ add: 'attribute', to: 'entity' }, { toggle: 'entity/filter' }],
    action: { undo: true },
    expected: { xml: nameInFilter, selected: 'entity', collapsed: ['entity/filter'] },
  },
  {
    name: 'opens the closed branch of the node Undo selects',
    xml: nameInFilter,
    before: [{ select: 'entity/filter/condition[1]' }, { remove: 'entity/filter/condition[1]', via: 'row' }, { toggle: 'entity/filter' }],
    action: { undo: true },
    expected: { xml: nameInFilter, selected: 'entity/filter/condition[1]' },
  },
];
