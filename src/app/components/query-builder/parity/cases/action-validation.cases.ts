/** What the checks say after an action. D1, D2 and D5 mark what the new validation changed on purpose. */
import { Action, ActionVerdicts } from '../action-types';
import { ServerBehaviour } from '../case-types';
import { accountQuery, attr, condition, filter, link, off } from './rendered-xml';

export interface ActionValidationCase {
  name: string;
  xml: string;
  /** How the server answers from the start. */
  server?: ServerBehaviour;
  /** How it answers from the actions on. */
  serverThen?: ServerBehaviour;
  actions: Action[];
  expected: ActionVerdicts;
  quirk?: string;
}

const contactLink = 'name="contact" from="contactid" to="primarycontactid" alias="c"';
const comparesWithLink = accountQuery(link(contactLink), filter(condition('attribute="name" operator="eq" valueof="c.fullname"')));

const valid: ActionVerdicts = { executableChanges: [], canExecute: true, errors: {}, checking: [], requests: [] };
const offLinkNamed: ActionVerdicts['errors'] = {
  'entity/filter/condition': [
    { field: 'valueof', message: "'c' cannot be reached from inside this link-entity. Use the alias of a link-entity around it, or the name of the main entity." }
  ]
};

export const actionValidationCases: ActionValidationCase[] = [
  {
    name: 'turning off the link that a condition compares with',
    xml: comparesWithLink,
    actions: [{ turnOff: 'entity/link-entity', via: 'row' }],
    // The condition that compares with the link is checked again
    expected: { ...valid, executableChanges: [false], canExecute: false, errors: offLinkNamed },
    quirk: 'D1',
  },
  {
    name: 'parsing a query whose compared link is turned off, for comparison with the case above',
    xml: comparesWithLink,
    actions: [{ parse: accountQuery(off(link(contactLink)), filter(condition('attribute="name" operator="eq" valueof="c.fullname"'))) }],
    expected: { ...valid, executableChanges: [false], canExecute: false, errors: offLinkNamed },
  },
  {
    name: 'changing the entity before the columns of the new one arrive',
    xml: accountQuery(attr('name')),
    serverThen: { columns: 'wait' },
    actions: [{ write: 'name', on: 'entity', text: 'contact' }],
    // Not an error yet: that `contact` has no `name` column is known when its list arrives
    expected: { ...valid, executableChanges: [false], canExecute: false, checking: ['entity/attribute'], requests: ['columns:contact'] },
    quirk: 'D2',
  },
  {
    name: 'writing a column name after that change, before the columns arrive',
    xml: accountQuery(attr('name')),
    serverThen: { columns: 'wait' },
    actions: [{ write: 'name', on: 'entity', text: 'contact' }, { write: 'name', on: 'entity/attribute', text: 'nothing' }],
    expected: { ...valid, executableChanges: [false], canExecute: false, checking: ['entity/attribute'], requests: ['columns:contact'] },
    quirk: 'D2',
  },
  {
    name: 'closing one node',
    xml: accountQuery(link(contactLink, attr('fullname'))),
    actions: [{ toggle: 'entity/link-entity' }],
    expected: valid,
  },
  {
    name: 'closing all nodes',
    xml: accountQuery(link(contactLink, attr('fullname'))),
    actions: [{ collapseAll: true }],
    // Closing a node checks nothing again
    expected: valid,
    quirk: 'D5',
  },
  {
    name: 'opening all nodes',
    xml: accountQuery(link(contactLink, attr('fullname'))),
    actions: [{ expandAll: true }],
    expected: valid,
    quirk: 'D5',
  },
];
