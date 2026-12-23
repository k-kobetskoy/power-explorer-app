/**
 * The rules around the validators: a check in progress, a check that failed, a retry, a change of the metadata
 * and turned-off nodes.
 */
import { Expectation, ParityCase, ParityEvent } from '../case-types';
import { account, at, attribute, condition, contactLink, fetchOf, filter, off, order, where } from './case-xml';

export interface Scenarios {
  topic: string;
  cases: ParityCase[];
}

const COULD_NOT_CHECK = 'Could not check: *';
const NOT_A_COLUMN = (name: string) => `'${name}' is not a valid attribute.`;
const GUID = '00000000-0000-0000-0000-000000000001';

const valid: Expectation = { canExecute: true };
const consequence = { consequence: true } as const;

const nameColumn = account(attribute('name="name"'));
const nameChecking: Expectation = { canExecute: false, checking: ['entity', 'entity/attribute'] };

const columnUsers = account(
  order('attribute="name"')
  + attribute('name="name"')
  + filter(condition('attribute="numberofemployees" operator="eq" value="abc"')));

const entitiesFailed: Expectation = {
  canExecute: false,
  errors: {
    'entity': [at('name', COULD_NOT_CHECK)],
    'entity/attribute': [at('name', 'Parent entity could not be checked', consequence)],
  }
};

function retriedBy(name: string, event: ParityEvent): ParityCase {
  return {
    name, xml: nameColumn, server: { entities: 'fail' },
    expected: { ...entitiesFailed, requests: ['entities'] },
    then: [
      // A server that answers again does not start a new check by itself
      { event: { server: {} }, expected: { ...entitiesFailed, requests: [] } },
      { event, expected: { ...valid, requests: ['columns:account', 'entities'] } },
    ]
  };
}

export const SCENARIOS: Scenarios[] = [
  {
    topic: 'a check in progress',
    cases: [
      {
        name: 'blocks Execute, and columns wait for the check of their entity', xml: nameColumn, server: { entities: 'wait' },
        expected: { ...nameChecking, requests: ['entities'] },
        then: [{ event: { server: {} }, expected: { ...valid, requests: ['columns:account'] } }]
      },
      {
        name: 'blocks Execute while the columns are on their way', xml: nameColumn, server: { columns: 'wait' },
        expected: { canExecute: false, checking: ['entity/attribute'], requests: ['columns:account', 'entities'] },
        then: [{ event: { server: {} }, expected: { ...valid, requests: [] } }]
      },
      {
        name: 'blocks Execute while the columns of a join are on their way', xml: account(contactLink()), server: { joinColumns: 'wait' },
        expected: { canExecute: false, checking: ['entity/link-entity'] },
        then: [{ event: { server: {} }, expected: valid }]
      },
      {
        name: 'blocks Execute while the hierarchy keys are on their way',
        xml: where(condition(`attribute="accountid" operator="under" value="${GUID}"`)), server: { hierarchyKeys: 'wait' },
        expected: { canExecute: false, checking: ['entity/filter/condition'] },
        then: [{ event: { server: {} }, expected: valid }]
      },
      {
        name: 'lists in Execute the errors that are already known',
        quirk: 'D3',
        xml: fetchOf('top="0"', `<entity name="account">${attribute('name="name"')}</entity>`), server: { entities: 'wait' },
        expected: {
          ...nameChecking,
          errors: { fetch: [at('top', 'Must be a whole number from 1 to 5000 (now "0").')] }
        },
        then: [{
          event: { server: {} },
          expected: { canExecute: false, errors: { fetch: [at('top', 'Must be a whole number from 1 to 5000 (now "0").')] } }
        }]
      },
      {
        name: 'waits for a sign-in without an error', xml: nameColumn, server: { entities: 'signIn' },
        expected: { ...nameChecking, requests: ['entities'] },
        then: [
          { event: { server: {} }, expected: { ...nameChecking, requests: [] } },
          { event: { signInCompleted: true }, expected: { ...valid, requests: ['columns:account', 'entities'] } },
        ]
      },
    ]
  },
  {
    topic: 'a check that failed',
    cases: [
      {
        name: 'of the entity list: one error on each name, and the columns only follow it',
        xml: account(
          order('attribute="name"')
          + attribute('name="name"')
          + contactLink('', attribute('name="fullname"'))
          + filter(condition('attribute="name" operator="eq" value="a"'))),
        server: { entities: 'fail' },
        expected: {
          canExecute: false,
          errors: {
            'entity': [at('name', COULD_NOT_CHECK)],
            'entity/order': [at('attribute', 'The entity of this column could not be checked', consequence)],
            'entity/attribute': [at('name', 'Parent entity could not be checked', consequence)],
            'entity/link-entity': [
              at('name', COULD_NOT_CHECK),
              at('from', 'Link entity could not be checked', consequence),
              at('to', 'Parent entity could not be checked', consequence),
            ],
            'entity/link-entity/attribute': [at('name', 'Parent entity could not be checked', consequence)],
            'entity/filter/condition': [at('attribute', 'The entity of this column could not be checked', consequence)],
          }
        }
      },
      {
        name: 'of the columns: told on each column, while the rules that need the column type pass',
        xml: columnUsers, server: { columns: 'fail' },
        expected: {
          canExecute: false,
          errors: {
            'entity/order': [at('attribute', COULD_NOT_CHECK)],
            'entity/attribute': [at('name', COULD_NOT_CHECK)],
            'entity/filter/condition': [at('attribute', COULD_NOT_CHECK)],
          }
        },
        then: [
          { event: { server: {} }, expected: { canExecute: false, requests: [], errors: {
            'entity/order': [at('attribute', COULD_NOT_CHECK)],
            'entity/attribute': [at('name', COULD_NOT_CHECK)],
            'entity/filter/condition': [at('attribute', COULD_NOT_CHECK)],
          } } },
          {
            event: { reload: true },
            expected: { canExecute: false, errors: { 'entity/filter/condition': [at('value', '\'abc\' is not a whole number.')] } }
          },
        ]
      },
      {
        name: 'a table that answers without columns: no name of it is taken as valid',
        xml: '<fetch><entity name="emptytable"><attribute name="name" /><link-entity name="emptytable" from="name" /></entity></fetch>',
        expected: {
          canExecute: false,
          errors: {
            'entity/attribute': [at('name', 'No columns loaded')],
            'entity/link-entity': [at('from', 'No columns loaded')],
          }
        }
      },
      {
        name: 'of the columns of a join: told on from and to', xml: account(contactLink()), server: { joinColumns: 'fail' },
        expected: { canExecute: false, errors: { 'entity/link-entity': [at('from', COULD_NOT_CHECK), at('to', COULD_NOT_CHECK)] } }
      },
      {
        name: 'of the hierarchy keys: passes in silence',
        xml: where(condition(`attribute="accountid" operator="under" value="${GUID}"`)), server: { hierarchyKeys: 'fail' },
        expected: valid
      },
      retriedBy('is retried after a Reload', { reload: true }),
      retriedBy('is retried after a sign-in', { signInCompleted: true }),
      retriedBy('is retried after a change of the environment', { environment: 'other' }),
    ]
  },
  {
    topic: 'a change of the metadata',
    cases: [
      {
        name: 'another environment: the names are checked again', xml: account(contactLink()),
        expected: valid,
        then: [{
          event: { environment: 'other' },
          expected: {
            canExecute: false,
            errors: {
              'entity/link-entity': [
                at('name', 'Entity \'contact\' not found.'),
                at('from', 'Link entity name is not valid', consequence),
                at('to', '\'primarycontactid\' is not a column of account.'),
              ]
            }
          }
        }]
      },
      {
        name: 'another environment: a column that only it has', xml: account(attribute('name="legacycode"')),
        expected: { canExecute: false, errors: { 'entity/attribute': [at('name', NOT_A_COLUMN('legacycode'))] } },
        then: [{ event: { environment: 'other' }, expected: valid }]
      },
      {
        name: 'another environment: waits for the new columns instead of using the old ones',
        quirk: 'D4',
        xml: account(attribute('name="revenue"')),
        expected: valid,
        then: [
          { event: { server: { columns: 'wait' } }, expected: valid },
          { event: { environment: 'other' }, expected: { canExecute: false, checking: ['entity/attribute'] } },
          { event: { server: {} }, expected: { canExecute: false, errors: { 'entity/attribute': [at('name', NOT_A_COLUMN('revenue'))] } } },
        ]
      },
      {
        name: 'Reload: the names are asked again', xml: nameColumn,
        expected: valid,
        then: [{ event: { reload: true }, expected: { ...valid, requests: ['columns:account', 'entities'] } }]
      },
      {
        name: 'a logout: without an environment the names pass', xml: account(attribute('name="nosuch"')),
        expected: { canExecute: false, errors: { 'entity/attribute': [at('name', NOT_A_COLUMN('nosuch'))] } },
        then: [{ event: { environment: 'none' }, expected: { ...valid, requests: [] } }]
      },
      {
        name: 'a first connection: names that passed without an environment are checked',
        xml: account(attribute('name="nosuch"')), environment: 'none',
        expected: { ...valid, requests: [] },
        then: [{
          event: { environment: 'main' },
          expected: { canExecute: false, errors: { 'entity/attribute': [at('name', NOT_A_COLUMN('nosuch'))] } }
        }]
      },
    ]
  },
  {
    topic: 'turned-off nodes',
    cases: [
      {
        name: 'have their errors, which Execute does not list', xml: account(off(attribute('name="nosuch"'))),
        expected: { canExecute: true, errors: { 'entity/attribute': [at('name', NOT_A_COLUMN('nosuch'), { off: true })] } }
      },
      {
        name: 'include their children',
        xml: account(off(contactLink('', attribute('name="nosuch"')))),
        expected: { canExecute: true, errors: { 'entity/link-entity/attribute': [at('name', NOT_A_COLUMN('nosuch'), { off: true })] } }
      },
      {
        name: 'do not block Execute while they are checked', xml: account(off(attribute('name="name"'))), server: { columns: 'wait' },
        expected: { canExecute: true, checking: ['entity/attribute'] }
      },
      {
        name: 'do not take part in alias collisions',
        xml: account(contactLink('alias="c"') + off(contactLink('alias="c"'))),
        expected: valid
      },
    ]
  },
];
