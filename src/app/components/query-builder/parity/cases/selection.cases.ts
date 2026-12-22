/** Which node is selected after a delete, a Parse and a collapse (PER-151), and after Undo and Redo. */
import { ActionCase } from '../action-types';
import { accountQuery, attr, condition, entity, fetch, filter, link } from './rendered-xml';

const name = attr('name');
const revenue = attr('revenue');
const tags = attr('tags');
const nameIsA = condition('attribute="name" operator="eq" value="a"');
const revenueIsSet = condition('attribute="revenue" operator="not-null"');
const contactLink = 'name="contact" from="contactid" to="primarycontactid"';
const linked = accountQuery(name, link(contactLink, attr('fullname'), filter(condition('attribute="fullname" operator="null"'))), filter(nameIsA));
const nameInFilter = accountQuery(name, filter(nameIsA, revenueIsSet));
const afterParseUndo = 'Undo selects the node that was selected at the last change of the query, not the one selected before the Parse.';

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
    undo: ['entity/filter[1]'],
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
    undo: ['entity'],
    quirk: afterParseUndo,
  },
  {
    name: 'keeps the fetch selected after Parse',
    xml: accountQuery(name),
    before: [{ select: 'fetch' }],
    action: { parse: accountQuery(revenue) },
    expected: { xml: accountQuery(revenue), selected: 'fetch' },
    undo: ['entity'],
    quirk: afterParseUndo,
  },
  {
    name: 'selects the nearest ancestor when Parse takes the selected node away',
    xml: nameInFilter,
    before: [{ select: 'entity/filter/condition[1]' }],
    action: { parse: accountQuery(name, filter(nameIsA)) },
    expected: { xml: accountQuery(name, filter(nameIsA)), selected: 'entity/filter' },
    undo: ['entity'],
    quirk: afterParseUndo,
  },
  {
    name: 'selects the entity when Parse takes a whole link away',
    xml: linked,
    before: [{ select: 'entity/link-entity/attribute' }],
    action: { parse: accountQuery(name) },
    expected: { xml: accountQuery(name), selected: 'entity' },
    undo: ['entity'],
  },
  {
    name: 'selects the fetch when Parse takes the entity away',
    xml: accountQuery(name),
    before: [{ select: 'entity/attribute' }],
    action: { parse: fetch() },
    expected: { xml: fetch(), selected: 'fetch' },
    undo: ['entity'],
  },
  {
    name: 'keeps the place after Parse changes the entity',
    xml: accountQuery(name),
    before: [{ select: 'entity/attribute' }],
    action: { parse: fetch(entity('contact', attr('fullname'))) },
    expected: { xml: fetch(entity('contact', attr('fullname'))), selected: 'entity/attribute' },
    undo: ['entity'],
    quirk: afterParseUndo,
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
    expected: { xml: linked, selected: 'entity/link-entity' },
    undo: [],
  },
  {
    name: 'selects the collapsed node when the selection is deeper inside it',
    xml: linked,
    before: [{ select: 'entity/link-entity/filter/condition' }],
    action: { toggle: 'entity/link-entity' },
    expected: { xml: linked, selected: 'entity/link-entity' },
    undo: [],
  },
  {
    name: 'keeps the selection when another branch collapses',
    xml: linked,
    before: [{ select: 'entity/attribute' }],
    action: { toggle: 'entity/link-entity' },
    expected: { xml: linked, selected: 'entity/attribute' },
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
    expected: { xml: linked, selected: 'entity/link-entity' },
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

  // ---- Undo and Redo as actions ----
  {
    name: 'selects the restored node on Undo',
    xml: accountQuery(name, revenue),
    before: [{ remove: 'entity/attribute[1]', via: 'row' }],
    action: { undo: true },
    expected: { xml: accountQuery(name, revenue), selected: 'entity/attribute[1]' },
  },
  {
    name: 'selects the previous sibling on Redo of a delete',
    xml: accountQuery(name, revenue),
    before: [{ remove: 'entity/attribute[1]', via: 'row' }, { undo: true }],
    action: { redo: true },
    expected: { xml: accountQuery(name), selected: 'entity/attribute' },
  },
  {
    name: 'selects a node inside a collapsed node on Undo',
    xml: nameInFilter,
    before: [{ remove: 'entity/filter/condition[1]', via: 'row' }, { toggle: 'entity/filter' }],
    action: { undo: true },
    expected: { xml: nameInFilter, selected: 'entity/filter/condition[1]' },
    quirk: 'Undo can select a node inside a collapsed node: the tree does not show the selection.',
  },
];
