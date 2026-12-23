/** The fields of the fetch and of the entity. */
import { ActionCase, Field } from '../action-types';
import { accountQuery, attr, el, entity, fetch } from './rendered-xml';

const name = attr('name');
const plain = accountQuery(name);
const fetchWith = (attributes: string): string => el('fetch', attributes, entity('account', name));

const typed = (field: Field, text: string, attribute = `${field}="${text}"`): ActionCase => ({
  name: `writes ${field} of the fetch in one step`,
  xml: plain,
  before: [{ select: 'fetch' }],
  action: { write: field, on: 'fetch', text },
  expected: { xml: fetchWith(attribute), selected: 'fetch' },
  undo: ['fetch'],
});

const checked = (field: Field): ActionCase => ({
  name: `turns ${field} on with a click`,
  xml: plain,
  before: [{ select: 'fetch' }],
  action: { check: field, on: 'fetch' },
  expected: { xml: fetchWith(`${field}="true"`), selected: 'fetch' },
  undo: ['fetch'],
});

export const rootEntityCases: ActionCase[] = [
  typed('top', '25'),
  typed('count', '20'),
  typed('page', '2'),
  typed('paging-cookie', 'abc'),
  {
    name: 'empties top',
    xml: fetchWith('top="5"'),
    before: [{ select: 'fetch' }],
    action: { write: 'top', on: 'fetch', text: '' },
    expected: { xml: plain, selected: 'fetch' },
    undo: ['fetch'],
  },
  {
    name: 'picks the data source',
    xml: plain,
    before: [{ select: 'fetch' }],
    action: { pick: 'datasource', on: 'fetch', option: 'retained' },
    expected: { xml: fetchWith('datasource="retained"'), selected: 'fetch' },
    undo: ['fetch'],
  },
  {
    name: 'takes the data source away',
    xml: fetchWith('datasource="retained"'),
    before: [{ select: 'fetch' }],
    action: { pick: 'datasource', on: 'fetch', option: '' },
    expected: { xml: plain, selected: 'fetch' },
    undo: ['fetch'],
  },
  checked('distinct'),
  checked('aggregate'),
  checked('returntotalrecordcount'),
  checked('latematerialize'),
  checked('useraworderby'),
  {
    name: 'turns distinct off with a click',
    xml: fetchWith('distinct="true"'),
    before: [{ select: 'fetch' }],
    action: { check: 'distinct', on: 'fetch' },
    expected: { xml: plain, selected: 'fetch' },
    undo: ['fetch'],
  },

  // ---- Entity ----
  {
    name: 'writes the name of the entity and keeps what is under it',
    xml: plain,
    action: { write: 'name', on: 'entity', text: 'contact' },
    expected: { xml: fetch(entity('contact', name)), selected: 'entity' },
    undo: ['entity'],
  },
  {
    name: 'picks the entity',
    xml: plain,
    action: { pick: 'name', on: 'entity', option: 'contact' },
    expected: { xml: fetch(entity('contact', name)), selected: 'entity' },
    undo: ['entity'],
  },
  {
    name: 'clears the entity with its button',
    xml: plain,
    action: { clear: 'name', on: 'entity' },
    expected: { xml: fetch(entity('', name)), selected: 'entity' },
    undo: ['entity'],
  },
  {
    name: 'empties the name of the entity',
    xml: plain,
    action: { write: 'name', on: 'entity', text: '' },
    expected: { xml: fetch(entity('', name)), selected: 'entity' },
    undo: ['entity'],
  },
];
