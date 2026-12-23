/** Cases moved from the specs of the per-node validators and of the validation of the tree. */
import { Expectation, ParityCase } from '../case-types';
import { account, at, attribute, condition, contactLink, entityOf, fetchOf, link, where } from './case-xml';

export interface CaseGroup {
  topic: string;
  cases: ParityCase[];
}

const valid: Expectation = { canExecute: true };

const linkTo = (column: string) => link(`name="account" from="${column}" to="${column}"`);
const notAColumn = (column: string) => `'${column}' is not a column of account.`;
const noSuchOperator = (operator: string) => `'${operator}' is not a valid condition operator`;
const notOn = 'Dataverse does not support the operator \'not-on\'';

const joinOn = (from: string) => account(link(`name="contact" from="${from}" to="${from === 'contactid' ? 'primarycontactid' : 'accountid'}"`));

export const MOVED_TREE_RULES: CaseGroup[] = [
  {
    topic: 'the text of an attribute',
    cases: [
      {
        name: 'an alias with a space is rejected', xml: account(attribute('name="name" alias="my alias"')),
        expected: {
          canExecute: false,
          errors: {
            'entity/attribute': [at('alias', 'Alias must start with a letter or underscore and contain only letters, digits, underscores and dots.')]
          }
        }
      },
      {
        name: 'contains and does-not-contain are not operators',
        xml: where(['contains', 'does-not-contain'].map(operator => condition(`attribute="name" operator="${operator}" value="a"`)).join('')),
        expected: {
          canExecute: false,
          errors: {
            'entity/filter/condition': [at('operator', noSuchOperator('contains'))],
            'entity/filter/condition[1]': [at('operator', noSuchOperator('does-not-contain'))],
          }
        }
      },
      {
        name: 'not-on is rejected in any case and with spaces',
        xml: where(['NOT-ON', ' not-on '].map(operator => condition(`attribute="createdon" operator="${operator}" value="2026-01-01"`)).join('')),
        expected: {
          canExecute: false,
          errors: { 'entity/filter/condition': [at('operator', notOn)], 'entity/filter/condition[1]': [at('operator', notOn)] }
        }
      },
      {
        name: 'spaces around an operator, and eq-userteams, are accepted',
        xml: where(condition('attribute="name" operator=" eq " value="a"') + condition('attribute="ownerid" operator="eq-userteams"')),
        expected: valid
      },
      {
        name: 'groupby="false" and an empty function never block, with and without aggregate="false"',
        xml: account(attribute('name="name" groupby="false" aggregate=""')),
        expected: valid
      },
      {
        name: 'aggregate="false" on the fetch with false and empty flags',
        xml: fetchOf('aggregate="false"', `<entity name="account">${attribute('name="name" groupby="false" aggregate=""')}</entity>`),
        expected: valid
      },
      {
        name: 'no alias is asked for when the fetch aggregate is 0',
        xml: fetchOf('aggregate="0"', `<entity name="account">${attribute('name="name"')}</entity>`),
        expected: valid
      },
      {
        name: 'no alias is asked for when the fetch aggregate is false with spaces',
        xml: fetchOf('aggregate=" false "', `<entity name="account">${attribute('name="name"')}</entity>`),
        expected: valid
      },
    ]
  },
  {
    topic: 'names are compared exactly',
    cases: [
      {
        name: 'a column name with spaces around it', xml: account(attribute('name=" name "')),
        expected: { canExecute: false, errors: { 'entity/attribute': [at('name', '\' name \' is not a valid attribute.')] } }
      },
      {
        name: 'from and to give the same verdict for the same text',
        xml: account(linkTo('accountid') + linkTo('accountid ') + linkTo('ACCOUNTID')),
        expected: {
          canExecute: false,
          errors: {
            'entity/link-entity[1]': [at('from', notAColumn('accountid ')), at('to', notAColumn('accountid '))],
            'entity/link-entity[2]': [at('from', notAColumn('ACCOUNTID')), at('to', notAColumn('ACCOUNTID'))],
          }
        }
      },
    ]
  },
  {
    topic: 'columns of joins',
    cases: [
      {
        name: 'a table without columns: no to under it is taken as valid',
        xml: entityOf('emptytable', link('name="account" from="accountid" to="name"')),
        expected: { canExecute: false, errors: { 'entity/link-entity': [at('to', 'No columns loaded')] } }
      },
      {
        name: 'a join to a primary key reads the join columns only', xml: joinOn('parentcustomerid'),
        expected: { ...valid, requests: ['entities', 'joinColumns:account', 'joinColumns:contact'] }
      },
      {
        name: 'a join from a primary key reads the join columns only', xml: joinOn('contactid'),
        expected: { ...valid, requests: ['entities', 'joinColumns:account', 'joinColumns:contact'] }
      },
    ]
  },
  {
    topic: 'without an environment',
    cases: [
      {
        name: 'a valid query with a join stays valid after a logout',
        xml: account(attribute('name="name"') + contactLink()),
        expected: valid,
        then: [{ event: { environment: 'none' }, expected: { ...valid, requests: [] } }]
      },
    ]
  },
];
