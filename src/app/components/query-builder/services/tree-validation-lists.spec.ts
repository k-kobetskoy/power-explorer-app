/**
 * The validation through slow, failed and refused requests, Reload and other environments: what only the comparison
 * with the old validation checked, with the results written down.
 */
import { TestBed } from '@angular/core/testing';
import { ParityEvent, ReportedError, RequestKind, ServerAnswer, ServerBehaviour } from '../parity/case-types';
import {
  account, aggregateAccount, at, attribute, condition, contactLink, fetchOf, filter, order
} from '../parity/cases/case-xml';
import { setAttributes } from '../core/tree-operations';
import { indexOf } from '../core/tree-index';
import { NewDriver, Outcome } from './tree-validation-testing';

type Errors = [string, ReportedError[]][];

const runs = (errors: Errors, checking: string[], executeErrors = errors): Outcome => ({ errors, executeErrors, checking, canExecute: true });
const blocked = (errors: Errors, checking: string[], executeErrors = errors): Outcome => ({ errors, executeErrors, checking, canExecute: false });

const GUID = '00000000-0000-0000-0000-000000000001';

/** Needs all four lists. Without an error of its own, so that only the lists keep it from running. */
const VALID_LISTS = account(
  order('attribute="name"')
  + attribute('name="name"')
  + contactLink('alias="c"', attribute('name="fullname"'))
  + filter(condition(`attribute="accountid" operator="under" value="${GUID}"`)
    + condition('attribute="numberofemployees" operator="eq" value="1"')
    + condition('attribute="name" operator="eq" valueof="c.fullname"')));

/** The same lists, with errors that need a list and errors that need none. */
const WRONG_LISTS = fetchOf('top="0"', '<entity name="account">'
  + order('attribute="tags"')
  + attribute('name="name" alias="1a"')
  + attribute('name="nosuch"')
  + contactLink('alias="c"', attribute('name="fullname"'))
  + filter(condition('attribute="name" operator="under" value="x"')
    + condition('attribute="numberofemployees" operator="eq" value="abc"')
    + condition('attribute="numberofemployees" operator="eq" valueof="c.fullname"'))
  + '</entity>');

const AGGREGATE = aggregateAccount(attribute('name="name" alias="s" aggregate="sum"') + order('alias="s"'));

/** An answer, then a Reload and another environment, each first with the list awaited again. */
function eventsFor(kind: RequestKind, answer: ServerAnswer): ParityEvent[] {
  const answered: ParityEvent = { server: {} };
  const again: ParityEvent = { server: { [kind]: answer } };
  return [
    answered, { signInCompleted: true },
    again, { reload: true }, answered,
    again, { environment: 'other' }, answered,
    again, { environment: 'main' }, answered,
    { reload: true }
  ];
}

const NOT_FOUND = at('name', "Entity 'contact' not found.");
const LINK_NOT_VALID = at('from', 'Link entity name is not valid');
const NOT_IN_ACCOUNT = at('to', "'primarycontactid' is not a column of account.");
const PARENT_NOT_VALID = at('name', 'Parent entity is not valid');
const NO_COLUMN_EMPLOYEES = at('attribute', "'numberofemployees' is not a valid attribute.");
const TOP = at('top', 'Must be a whole number from 1 to 5000 (now "0").');
const ALIAS = at('alias', 'Alias must start with a letter or underscore and contain only letters, digits, underscores and dots.');
const SORT_BY_TAGS = at('attribute', "Dataverse cannot sort by the multi-select choice column 'tags'.");
const NO_COLUMN_NOSUCH = at('name', "'nosuch' is not a valid attribute.");
const UNDER = at('operator', "Operator 'under' works only on the primary key of a table with a hierarchy. 'name' is not one.");
const NOT_A_NUMBER = at('value', "'abc' is not a whole number.");
const TYPES_DIFFER = at('valueof', "'c.fullname' is a String column, 'numberofemployees' is a Integer column. Compare columns of the same type.");
const NO_COLUMN_TAGS = at('attribute', "'tags' is not a valid attribute.");
const SUM = at('aggregate', "Sum works only on number columns, and 'name' is not one.");
const NAME_UNCHECKED = at('name', 'Could not check: *');
const OWNER_UNCHECKED = at('attribute', 'The entity of this column could not be checked');
const PARENT_UNCHECKED = at('name', 'Parent entity could not be checked');
const LINK_UNCHECKED = at('from', 'Link entity could not be checked');
const PARENT_UNCHECKED_TO = at('to', 'Parent entity could not be checked');
const ATTRIBUTE_UNCHECKED = at('attribute', 'Could not check: *');
const FROM_UNCHECKED = at('from', 'Could not check: *');
const TO_UNCHECKED = at('to', 'Could not check: *');

const CHECKING = blocked([], ['entity', 'entity/attribute', 'entity/filter/condition', 'entity/filter/condition[1]', 'entity/filter/condition[2]', 'entity/link-entity', 'entity/link-entity/attribute', 'entity/order']);
const VALID = runs([], []);
const OTHER_ENV = blocked([['entity/link-entity', [NOT_FOUND, LINK_NOT_VALID, NOT_IN_ACCOUNT]], ['entity/link-entity/attribute', [PARENT_NOT_VALID]], ['entity/filter/condition[1]', [NO_COLUMN_EMPLOYEES]]], [], [['entity/link-entity', [NOT_FOUND, NOT_IN_ACCOUNT]], ['entity/filter/condition[1]', [NO_COLUMN_EMPLOYEES]]]);
const WRONG_CHECKING = blocked([['fetch', [TOP]], ['entity/attribute', [ALIAS]]], ['entity', 'entity/attribute', 'entity/attribute[1]', 'entity/filter/condition', 'entity/filter/condition[1]', 'entity/filter/condition[2]', 'entity/link-entity', 'entity/link-entity/attribute', 'entity/order']);
const WRONG = blocked([['fetch', [TOP]], ['entity/order', [SORT_BY_TAGS]], ['entity/attribute', [ALIAS]], ['entity/attribute[1]', [NO_COLUMN_NOSUCH]], ['entity/filter/condition', [UNDER]], ['entity/filter/condition[1]', [NOT_A_NUMBER]], ['entity/filter/condition[2]', [TYPES_DIFFER]]], []);
const WRONG_OTHER_ENV = blocked([['fetch', [TOP]], ['entity/order', [NO_COLUMN_TAGS]], ['entity/attribute', [ALIAS]], ['entity/attribute[1]', [NO_COLUMN_NOSUCH]], ['entity/link-entity', [NOT_FOUND, LINK_NOT_VALID, NOT_IN_ACCOUNT]], ['entity/link-entity/attribute', [PARENT_NOT_VALID]], ['entity/filter/condition', [UNDER]], ['entity/filter/condition[1]', [NO_COLUMN_EMPLOYEES]], ['entity/filter/condition[2]', [NO_COLUMN_EMPLOYEES]]], [], [['fetch', [TOP]], ['entity/order', [NO_COLUMN_TAGS]], ['entity/attribute', [ALIAS]], ['entity/attribute[1]', [NO_COLUMN_NOSUCH]], ['entity/link-entity', [NOT_FOUND, NOT_IN_ACCOUNT]], ['entity/filter/condition', [UNDER]], ['entity/filter/condition[1]', [NO_COLUMN_EMPLOYEES]], ['entity/filter/condition[2]', [NO_COLUMN_EMPLOYEES]]]);
const AGGREGATE_CHECKING = blocked([], ['entity', 'entity/attribute']);
const AGGREGATE_WRONG = blocked([['entity/attribute', [SUM]]], []);
const NO_ENTITIES = blocked([['entity', [NAME_UNCHECKED]], ['entity/order', [OWNER_UNCHECKED]], ['entity/attribute', [PARENT_UNCHECKED]], ['entity/link-entity', [NAME_UNCHECKED, LINK_UNCHECKED, PARENT_UNCHECKED_TO]], ['entity/link-entity/attribute', [PARENT_UNCHECKED]], ['entity/filter/condition', [OWNER_UNCHECKED]], ['entity/filter/condition[1]', [OWNER_UNCHECKED]], ['entity/filter/condition[2]', [OWNER_UNCHECKED]]], [], [['entity', [NAME_UNCHECKED]], ['entity/link-entity', [NAME_UNCHECKED]]]);
const WRONG_NO_ENTITIES = blocked([['fetch', [TOP]], ['entity', [NAME_UNCHECKED]], ['entity/order', [OWNER_UNCHECKED]], ['entity/attribute', [PARENT_UNCHECKED, ALIAS]], ['entity/attribute[1]', [PARENT_UNCHECKED]], ['entity/link-entity', [NAME_UNCHECKED, LINK_UNCHECKED, PARENT_UNCHECKED_TO]], ['entity/link-entity/attribute', [PARENT_UNCHECKED]], ['entity/filter/condition', [OWNER_UNCHECKED]], ['entity/filter/condition[1]', [OWNER_UNCHECKED]], ['entity/filter/condition[2]', [OWNER_UNCHECKED]]], [], [['fetch', [TOP]], ['entity', [NAME_UNCHECKED]], ['entity/attribute', [ALIAS]], ['entity/link-entity', [NAME_UNCHECKED]]]);
const AGGREGATE_NO_ENTITIES = blocked([['entity', [NAME_UNCHECKED]], ['entity/attribute', [PARENT_UNCHECKED]]], [], [['entity', [NAME_UNCHECKED]]]);
const COLUMNS_AWAITED = blocked([], ['entity/attribute', 'entity/filter/condition', 'entity/filter/condition[1]', 'entity/filter/condition[2]', 'entity/link-entity/attribute', 'entity/order']);
const OTHER_COLUMNS_AWAITED = blocked([['entity/link-entity', [NOT_FOUND, LINK_NOT_VALID, NOT_IN_ACCOUNT]], ['entity/link-entity/attribute', [PARENT_NOT_VALID]]], ['entity/attribute', 'entity/filter/condition', 'entity/filter/condition[1]', 'entity/filter/condition[2]', 'entity/order'], [['entity/link-entity', [NOT_FOUND, NOT_IN_ACCOUNT]]]);
const WRONG_COLUMNS_AWAITED = blocked([['fetch', [TOP]], ['entity/attribute', [ALIAS]]], ['entity/attribute', 'entity/attribute[1]', 'entity/filter/condition', 'entity/filter/condition[1]', 'entity/filter/condition[2]', 'entity/link-entity/attribute', 'entity/order']);
const WRONG_OTHER_COLUMNS_AWAITED = blocked([['fetch', [TOP]], ['entity/attribute', [ALIAS]], ['entity/link-entity', [NOT_FOUND, LINK_NOT_VALID, NOT_IN_ACCOUNT]], ['entity/link-entity/attribute', [PARENT_NOT_VALID]]], ['entity/attribute', 'entity/attribute[1]', 'entity/filter/condition', 'entity/filter/condition[1]', 'entity/filter/condition[2]', 'entity/order'], [['fetch', [TOP]], ['entity/attribute', [ALIAS]], ['entity/link-entity', [NOT_FOUND, NOT_IN_ACCOUNT]]]);
const AGGREGATE_COLUMNS_AWAITED = blocked([], ['entity/attribute']);
const NO_COLUMNS = blocked([['entity/order', [ATTRIBUTE_UNCHECKED]], ['entity/attribute', [NAME_UNCHECKED]], ['entity/link-entity/attribute', [NAME_UNCHECKED]], ['entity/filter/condition', [ATTRIBUTE_UNCHECKED]], ['entity/filter/condition[1]', [ATTRIBUTE_UNCHECKED]], ['entity/filter/condition[2]', [ATTRIBUTE_UNCHECKED]]], []);
const OTHER_NO_COLUMNS = blocked([['entity/order', [ATTRIBUTE_UNCHECKED]], ['entity/attribute', [NAME_UNCHECKED]], ['entity/link-entity', [NOT_FOUND, LINK_NOT_VALID, NOT_IN_ACCOUNT]], ['entity/link-entity/attribute', [PARENT_NOT_VALID]], ['entity/filter/condition', [ATTRIBUTE_UNCHECKED]], ['entity/filter/condition[1]', [ATTRIBUTE_UNCHECKED]], ['entity/filter/condition[2]', [ATTRIBUTE_UNCHECKED]]], [], [['entity/order', [ATTRIBUTE_UNCHECKED]], ['entity/attribute', [NAME_UNCHECKED]], ['entity/link-entity', [NOT_FOUND, NOT_IN_ACCOUNT]], ['entity/filter/condition', [ATTRIBUTE_UNCHECKED]], ['entity/filter/condition[1]', [ATTRIBUTE_UNCHECKED]], ['entity/filter/condition[2]', [ATTRIBUTE_UNCHECKED]]]);
const WRONG_NO_COLUMNS = blocked([['fetch', [TOP]], ['entity/order', [ATTRIBUTE_UNCHECKED]], ['entity/attribute', [NAME_UNCHECKED, ALIAS]], ['entity/attribute[1]', [NAME_UNCHECKED]], ['entity/link-entity/attribute', [NAME_UNCHECKED]], ['entity/filter/condition', [ATTRIBUTE_UNCHECKED]], ['entity/filter/condition[1]', [ATTRIBUTE_UNCHECKED]], ['entity/filter/condition[2]', [ATTRIBUTE_UNCHECKED]]], []);
const WRONG_OTHER_NO_COLUMNS = blocked([['fetch', [TOP]], ['entity/order', [ATTRIBUTE_UNCHECKED]], ['entity/attribute', [NAME_UNCHECKED, ALIAS]], ['entity/attribute[1]', [NAME_UNCHECKED]], ['entity/link-entity', [NOT_FOUND, LINK_NOT_VALID, NOT_IN_ACCOUNT]], ['entity/link-entity/attribute', [PARENT_NOT_VALID]], ['entity/filter/condition', [ATTRIBUTE_UNCHECKED]], ['entity/filter/condition[1]', [ATTRIBUTE_UNCHECKED]], ['entity/filter/condition[2]', [ATTRIBUTE_UNCHECKED]]], [], [['fetch', [TOP]], ['entity/order', [ATTRIBUTE_UNCHECKED]], ['entity/attribute', [NAME_UNCHECKED, ALIAS]], ['entity/attribute[1]', [NAME_UNCHECKED]], ['entity/link-entity', [NOT_FOUND, NOT_IN_ACCOUNT]], ['entity/filter/condition', [ATTRIBUTE_UNCHECKED]], ['entity/filter/condition[1]', [ATTRIBUTE_UNCHECKED]], ['entity/filter/condition[2]', [ATTRIBUTE_UNCHECKED]]]);
const AGGREGATE_NO_COLUMNS = blocked([['entity/attribute', [NAME_UNCHECKED]]], []);
const JOINS_AWAITED = blocked([], ['entity/link-entity']);
const OTHER_JOINS_AWAITED = blocked([['entity/link-entity', [NOT_FOUND, LINK_NOT_VALID]], ['entity/link-entity/attribute', [PARENT_NOT_VALID]], ['entity/filter/condition[1]', [NO_COLUMN_EMPLOYEES]]], ['entity/link-entity'], [['entity/link-entity', [NOT_FOUND]], ['entity/filter/condition[1]', [NO_COLUMN_EMPLOYEES]]]);
const WRONG_JOINS_AWAITED = blocked([['fetch', [TOP]], ['entity/order', [SORT_BY_TAGS]], ['entity/attribute', [ALIAS]], ['entity/attribute[1]', [NO_COLUMN_NOSUCH]], ['entity/filter/condition', [UNDER]], ['entity/filter/condition[1]', [NOT_A_NUMBER]], ['entity/filter/condition[2]', [TYPES_DIFFER]]], ['entity/link-entity']);
const WRONG_OTHER_JOINS_AWAITED = blocked([['fetch', [TOP]], ['entity/order', [NO_COLUMN_TAGS]], ['entity/attribute', [ALIAS]], ['entity/attribute[1]', [NO_COLUMN_NOSUCH]], ['entity/link-entity', [NOT_FOUND, LINK_NOT_VALID]], ['entity/link-entity/attribute', [PARENT_NOT_VALID]], ['entity/filter/condition', [UNDER]], ['entity/filter/condition[1]', [NO_COLUMN_EMPLOYEES]], ['entity/filter/condition[2]', [NO_COLUMN_EMPLOYEES]]], ['entity/link-entity'], [['fetch', [TOP]], ['entity/order', [NO_COLUMN_TAGS]], ['entity/attribute', [ALIAS]], ['entity/attribute[1]', [NO_COLUMN_NOSUCH]], ['entity/link-entity', [NOT_FOUND]], ['entity/filter/condition', [UNDER]], ['entity/filter/condition[1]', [NO_COLUMN_EMPLOYEES]], ['entity/filter/condition[2]', [NO_COLUMN_EMPLOYEES]]]);
const NO_JOINS = blocked([['entity/link-entity', [FROM_UNCHECKED, TO_UNCHECKED]]], []);
const OTHER_NO_JOINS = blocked([['entity/link-entity', [NOT_FOUND, LINK_NOT_VALID, TO_UNCHECKED]], ['entity/link-entity/attribute', [PARENT_NOT_VALID]], ['entity/filter/condition[1]', [NO_COLUMN_EMPLOYEES]]], [], [['entity/link-entity', [NOT_FOUND, TO_UNCHECKED]], ['entity/filter/condition[1]', [NO_COLUMN_EMPLOYEES]]]);
const WRONG_NO_JOINS = blocked([['fetch', [TOP]], ['entity/order', [SORT_BY_TAGS]], ['entity/attribute', [ALIAS]], ['entity/attribute[1]', [NO_COLUMN_NOSUCH]], ['entity/link-entity', [FROM_UNCHECKED, TO_UNCHECKED]], ['entity/filter/condition', [UNDER]], ['entity/filter/condition[1]', [NOT_A_NUMBER]], ['entity/filter/condition[2]', [TYPES_DIFFER]]], []);
const WRONG_OTHER_NO_JOINS = blocked([['fetch', [TOP]], ['entity/order', [NO_COLUMN_TAGS]], ['entity/attribute', [ALIAS]], ['entity/attribute[1]', [NO_COLUMN_NOSUCH]], ['entity/link-entity', [NOT_FOUND, LINK_NOT_VALID, TO_UNCHECKED]], ['entity/link-entity/attribute', [PARENT_NOT_VALID]], ['entity/filter/condition', [UNDER]], ['entity/filter/condition[1]', [NO_COLUMN_EMPLOYEES]], ['entity/filter/condition[2]', [NO_COLUMN_EMPLOYEES]]], [], [['fetch', [TOP]], ['entity/order', [NO_COLUMN_TAGS]], ['entity/attribute', [ALIAS]], ['entity/attribute[1]', [NO_COLUMN_NOSUCH]], ['entity/link-entity', [NOT_FOUND, TO_UNCHECKED]], ['entity/filter/condition', [UNDER]], ['entity/filter/condition[1]', [NO_COLUMN_EMPLOYEES]], ['entity/filter/condition[2]', [NO_COLUMN_EMPLOYEES]]]);
const KEYS_AWAITED = blocked([], ['entity/filter/condition']);
const OTHER_KEYS_AWAITED = blocked([['entity/link-entity', [NOT_FOUND, LINK_NOT_VALID, NOT_IN_ACCOUNT]], ['entity/link-entity/attribute', [PARENT_NOT_VALID]], ['entity/filter/condition[1]', [NO_COLUMN_EMPLOYEES]]], ['entity/filter/condition'], [['entity/link-entity', [NOT_FOUND, NOT_IN_ACCOUNT]], ['entity/filter/condition[1]', [NO_COLUMN_EMPLOYEES]]]);

interface Run {
  kind: RequestKind;
  answer: ServerAnswer;
  query: string;
  /** After Parse, then after each event. */
  steps: Outcome[];
  /** How often each list was asked for in all steps. */
  requests: Record<string, number>;
}

const RUNS: Run[] = [
  {
    kind: 'entities', answer: 'wait', query: VALID_LISTS,
    steps: [CHECKING, VALID, VALID, VALID, CHECKING, VALID, VALID, CHECKING, OTHER_ENV, OTHER_ENV, CHECKING, VALID, VALID],
    requests: { 'columns:account': 5, 'columns:contact': 4, 'entities': 5, 'hierarchyKeys:account': 5, 'joinColumns:account': 5, 'joinColumns:contact': 4 }
  },
  {
    kind: 'entities', answer: 'wait', query: WRONG_LISTS,
    steps: [WRONG_CHECKING, WRONG, WRONG, WRONG, WRONG_CHECKING, WRONG, WRONG, WRONG_CHECKING, WRONG_OTHER_ENV, WRONG_OTHER_ENV, WRONG_CHECKING, WRONG, WRONG],
    requests: { 'columns:account': 5, 'columns:contact': 4, 'entities': 5, 'joinColumns:account': 5, 'joinColumns:contact': 4 }
  },
  {
    kind: 'entities', answer: 'wait', query: AGGREGATE,
    steps: [AGGREGATE_CHECKING, AGGREGATE_WRONG, AGGREGATE_WRONG, AGGREGATE_WRONG, AGGREGATE_CHECKING, AGGREGATE_WRONG, AGGREGATE_WRONG, AGGREGATE_CHECKING, AGGREGATE_WRONG, AGGREGATE_WRONG, AGGREGATE_CHECKING, AGGREGATE_WRONG, AGGREGATE_WRONG],
    requests: { 'columns:account': 5, 'entities': 5 }
  },
  {
    kind: 'entities', answer: 'fail', query: VALID_LISTS,
    steps: [NO_ENTITIES, NO_ENTITIES, VALID, VALID, NO_ENTITIES, NO_ENTITIES, NO_ENTITIES, NO_ENTITIES, NO_ENTITIES, NO_ENTITIES, NO_ENTITIES, NO_ENTITIES, VALID],
    requests: { 'columns:account': 2, 'columns:contact': 2, 'entities': 6, 'hierarchyKeys:account': 2, 'joinColumns:account': 2, 'joinColumns:contact': 2 }
  },
  {
    kind: 'entities', answer: 'fail', query: WRONG_LISTS,
    steps: [WRONG_NO_ENTITIES, WRONG_NO_ENTITIES, WRONG, WRONG, WRONG_NO_ENTITIES, WRONG_NO_ENTITIES, WRONG_NO_ENTITIES, WRONG_NO_ENTITIES, WRONG_NO_ENTITIES, WRONG_NO_ENTITIES, WRONG_NO_ENTITIES, WRONG_NO_ENTITIES, WRONG],
    requests: { 'columns:account': 2, 'columns:contact': 2, 'entities': 6, 'joinColumns:account': 2, 'joinColumns:contact': 2 }
  },
  {
    kind: 'entities', answer: 'fail', query: AGGREGATE,
    steps: [AGGREGATE_NO_ENTITIES, AGGREGATE_NO_ENTITIES, AGGREGATE_WRONG, AGGREGATE_WRONG, AGGREGATE_NO_ENTITIES, AGGREGATE_NO_ENTITIES, AGGREGATE_NO_ENTITIES, AGGREGATE_NO_ENTITIES, AGGREGATE_NO_ENTITIES, AGGREGATE_NO_ENTITIES, AGGREGATE_NO_ENTITIES, AGGREGATE_NO_ENTITIES, AGGREGATE_WRONG],
    requests: { 'columns:account': 2, 'entities': 6 }
  },
  {
    kind: 'entities', answer: 'signIn', query: VALID_LISTS,
    steps: [CHECKING, CHECKING, VALID, VALID, CHECKING, CHECKING, CHECKING, CHECKING, CHECKING, CHECKING, CHECKING, CHECKING, VALID],
    requests: { 'columns:account': 2, 'columns:contact': 2, 'entities': 6, 'hierarchyKeys:account': 2, 'joinColumns:account': 2, 'joinColumns:contact': 2 }
  },
  {
    kind: 'entities', answer: 'signIn', query: WRONG_LISTS,
    steps: [WRONG_CHECKING, WRONG_CHECKING, WRONG, WRONG, WRONG_CHECKING, WRONG_CHECKING, WRONG_CHECKING, WRONG_CHECKING, WRONG_CHECKING, WRONG_CHECKING, WRONG_CHECKING, WRONG_CHECKING, WRONG],
    requests: { 'columns:account': 2, 'columns:contact': 2, 'entities': 6, 'joinColumns:account': 2, 'joinColumns:contact': 2 }
  },
  {
    kind: 'entities', answer: 'signIn', query: AGGREGATE,
    steps: [AGGREGATE_CHECKING, AGGREGATE_CHECKING, AGGREGATE_WRONG, AGGREGATE_WRONG, AGGREGATE_CHECKING, AGGREGATE_CHECKING, AGGREGATE_CHECKING, AGGREGATE_CHECKING, AGGREGATE_CHECKING, AGGREGATE_CHECKING, AGGREGATE_CHECKING, AGGREGATE_CHECKING, AGGREGATE_WRONG],
    requests: { 'columns:account': 2, 'entities': 6 }
  },
  {
    kind: 'columns', answer: 'wait', query: VALID_LISTS,
    steps: [COLUMNS_AWAITED, VALID, VALID, VALID, COLUMNS_AWAITED, VALID, VALID, OTHER_COLUMNS_AWAITED, OTHER_ENV, OTHER_ENV, COLUMNS_AWAITED, VALID, VALID],
    requests: { 'columns:account': 5, 'columns:contact': 4, 'entities': 5, 'hierarchyKeys:account': 5, 'joinColumns:account': 5, 'joinColumns:contact': 4 }
  },
  {
    kind: 'columns', answer: 'wait', query: WRONG_LISTS,
    steps: [WRONG_COLUMNS_AWAITED, WRONG, WRONG, WRONG, WRONG_COLUMNS_AWAITED, WRONG, WRONG, WRONG_OTHER_COLUMNS_AWAITED, WRONG_OTHER_ENV, WRONG_OTHER_ENV, WRONG_COLUMNS_AWAITED, WRONG, WRONG],
    requests: { 'columns:account': 5, 'columns:contact': 4, 'entities': 5, 'joinColumns:account': 5, 'joinColumns:contact': 4 }
  },
  {
    kind: 'columns', answer: 'wait', query: AGGREGATE,
    steps: [AGGREGATE_COLUMNS_AWAITED, AGGREGATE_WRONG, AGGREGATE_WRONG, AGGREGATE_WRONG, AGGREGATE_COLUMNS_AWAITED, AGGREGATE_WRONG, AGGREGATE_WRONG, AGGREGATE_COLUMNS_AWAITED, AGGREGATE_WRONG, AGGREGATE_WRONG, AGGREGATE_COLUMNS_AWAITED, AGGREGATE_WRONG, AGGREGATE_WRONG],
    requests: { 'columns:account': 5, 'entities': 5 }
  },
  {
    kind: 'columns', answer: 'fail', query: VALID_LISTS,
    steps: [NO_COLUMNS, NO_COLUMNS, VALID, VALID, NO_COLUMNS, NO_COLUMNS, NO_COLUMNS, OTHER_NO_COLUMNS, OTHER_NO_COLUMNS, OTHER_NO_COLUMNS, NO_COLUMNS, NO_COLUMNS, VALID],
    requests: { 'columns:account': 6, 'columns:contact': 5, 'entities': 5, 'hierarchyKeys:account': 2, 'joinColumns:account': 5, 'joinColumns:contact': 4 }
  },
  {
    kind: 'columns', answer: 'fail', query: WRONG_LISTS,
    steps: [WRONG_NO_COLUMNS, WRONG_NO_COLUMNS, WRONG, WRONG, WRONG_NO_COLUMNS, WRONG_NO_COLUMNS, WRONG_NO_COLUMNS, WRONG_OTHER_NO_COLUMNS, WRONG_OTHER_NO_COLUMNS, WRONG_OTHER_NO_COLUMNS, WRONG_NO_COLUMNS, WRONG_NO_COLUMNS, WRONG],
    requests: { 'columns:account': 6, 'columns:contact': 5, 'entities': 5, 'joinColumns:account': 5, 'joinColumns:contact': 4 }
  },
  {
    kind: 'columns', answer: 'fail', query: AGGREGATE,
    steps: [AGGREGATE_NO_COLUMNS, AGGREGATE_NO_COLUMNS, AGGREGATE_WRONG, AGGREGATE_WRONG, AGGREGATE_NO_COLUMNS, AGGREGATE_NO_COLUMNS, AGGREGATE_NO_COLUMNS, AGGREGATE_NO_COLUMNS, AGGREGATE_NO_COLUMNS, AGGREGATE_NO_COLUMNS, AGGREGATE_NO_COLUMNS, AGGREGATE_NO_COLUMNS, AGGREGATE_WRONG],
    requests: { 'columns:account': 6, 'entities': 5 }
  },
  {
    kind: 'columns', answer: 'signIn', query: VALID_LISTS,
    steps: [COLUMNS_AWAITED, COLUMNS_AWAITED, VALID, VALID, COLUMNS_AWAITED, COLUMNS_AWAITED, COLUMNS_AWAITED, OTHER_COLUMNS_AWAITED, OTHER_COLUMNS_AWAITED, OTHER_COLUMNS_AWAITED, COLUMNS_AWAITED, COLUMNS_AWAITED, VALID],
    requests: { 'columns:account': 6, 'columns:contact': 5, 'entities': 5, 'hierarchyKeys:account': 2, 'joinColumns:account': 5, 'joinColumns:contact': 4 }
  },
  {
    kind: 'columns', answer: 'signIn', query: WRONG_LISTS,
    steps: [WRONG_COLUMNS_AWAITED, WRONG_COLUMNS_AWAITED, WRONG, WRONG, WRONG_COLUMNS_AWAITED, WRONG_COLUMNS_AWAITED, WRONG_COLUMNS_AWAITED, WRONG_OTHER_COLUMNS_AWAITED, WRONG_OTHER_COLUMNS_AWAITED, WRONG_OTHER_COLUMNS_AWAITED, WRONG_COLUMNS_AWAITED, WRONG_COLUMNS_AWAITED, WRONG],
    requests: { 'columns:account': 6, 'columns:contact': 5, 'entities': 5, 'joinColumns:account': 5, 'joinColumns:contact': 4 }
  },
  {
    kind: 'columns', answer: 'signIn', query: AGGREGATE,
    steps: [AGGREGATE_COLUMNS_AWAITED, AGGREGATE_COLUMNS_AWAITED, AGGREGATE_WRONG, AGGREGATE_WRONG, AGGREGATE_COLUMNS_AWAITED, AGGREGATE_COLUMNS_AWAITED, AGGREGATE_COLUMNS_AWAITED, AGGREGATE_COLUMNS_AWAITED, AGGREGATE_COLUMNS_AWAITED, AGGREGATE_COLUMNS_AWAITED, AGGREGATE_COLUMNS_AWAITED, AGGREGATE_COLUMNS_AWAITED, AGGREGATE_WRONG],
    requests: { 'columns:account': 6, 'entities': 5 }
  },
  {
    kind: 'joinColumns', answer: 'wait', query: VALID_LISTS,
    steps: [JOINS_AWAITED, VALID, VALID, VALID, JOINS_AWAITED, VALID, VALID, OTHER_JOINS_AWAITED, OTHER_ENV, OTHER_ENV, JOINS_AWAITED, VALID, VALID],
    requests: { 'columns:account': 5, 'columns:contact': 4, 'entities': 5, 'hierarchyKeys:account': 5, 'joinColumns:account': 5, 'joinColumns:contact': 4 }
  },
  {
    kind: 'joinColumns', answer: 'wait', query: WRONG_LISTS,
    steps: [WRONG_JOINS_AWAITED, WRONG, WRONG, WRONG, WRONG_JOINS_AWAITED, WRONG, WRONG, WRONG_OTHER_JOINS_AWAITED, WRONG_OTHER_ENV, WRONG_OTHER_ENV, WRONG_JOINS_AWAITED, WRONG, WRONG],
    requests: { 'columns:account': 5, 'columns:contact': 4, 'entities': 5, 'joinColumns:account': 5, 'joinColumns:contact': 4 }
  },
  {
    kind: 'joinColumns', answer: 'wait', query: AGGREGATE,
    steps: [AGGREGATE_WRONG, AGGREGATE_WRONG, AGGREGATE_WRONG, AGGREGATE_WRONG, AGGREGATE_WRONG, AGGREGATE_WRONG, AGGREGATE_WRONG, AGGREGATE_WRONG, AGGREGATE_WRONG, AGGREGATE_WRONG, AGGREGATE_WRONG, AGGREGATE_WRONG, AGGREGATE_WRONG],
    requests: { 'columns:account': 5, 'entities': 5 }
  },
  {
    kind: 'joinColumns', answer: 'fail', query: VALID_LISTS,
    steps: [NO_JOINS, NO_JOINS, VALID, VALID, NO_JOINS, NO_JOINS, NO_JOINS, OTHER_NO_JOINS, OTHER_NO_JOINS, OTHER_NO_JOINS, NO_JOINS, NO_JOINS, VALID],
    requests: { 'columns:account': 5, 'columns:contact': 4, 'entities': 5, 'hierarchyKeys:account': 5, 'joinColumns:account': 6, 'joinColumns:contact': 5 }
  },
  {
    kind: 'joinColumns', answer: 'fail', query: WRONG_LISTS,
    steps: [WRONG_NO_JOINS, WRONG_NO_JOINS, WRONG, WRONG, WRONG_NO_JOINS, WRONG_NO_JOINS, WRONG_NO_JOINS, WRONG_OTHER_NO_JOINS, WRONG_OTHER_NO_JOINS, WRONG_OTHER_NO_JOINS, WRONG_NO_JOINS, WRONG_NO_JOINS, WRONG],
    requests: { 'columns:account': 5, 'columns:contact': 4, 'entities': 5, 'joinColumns:account': 6, 'joinColumns:contact': 5 }
  },
  {
    kind: 'joinColumns', answer: 'fail', query: AGGREGATE,
    steps: [AGGREGATE_WRONG, AGGREGATE_WRONG, AGGREGATE_WRONG, AGGREGATE_WRONG, AGGREGATE_WRONG, AGGREGATE_WRONG, AGGREGATE_WRONG, AGGREGATE_WRONG, AGGREGATE_WRONG, AGGREGATE_WRONG, AGGREGATE_WRONG, AGGREGATE_WRONG, AGGREGATE_WRONG],
    requests: { 'columns:account': 5, 'entities': 5 }
  },
  {
    kind: 'joinColumns', answer: 'signIn', query: VALID_LISTS,
    steps: [JOINS_AWAITED, JOINS_AWAITED, VALID, VALID, JOINS_AWAITED, JOINS_AWAITED, JOINS_AWAITED, OTHER_JOINS_AWAITED, OTHER_JOINS_AWAITED, OTHER_JOINS_AWAITED, JOINS_AWAITED, JOINS_AWAITED, VALID],
    requests: { 'columns:account': 5, 'columns:contact': 4, 'entities': 5, 'hierarchyKeys:account': 5, 'joinColumns:account': 6, 'joinColumns:contact': 5 }
  },
  {
    kind: 'joinColumns', answer: 'signIn', query: WRONG_LISTS,
    steps: [WRONG_JOINS_AWAITED, WRONG_JOINS_AWAITED, WRONG, WRONG, WRONG_JOINS_AWAITED, WRONG_JOINS_AWAITED, WRONG_JOINS_AWAITED, WRONG_OTHER_JOINS_AWAITED, WRONG_OTHER_JOINS_AWAITED, WRONG_OTHER_JOINS_AWAITED, WRONG_JOINS_AWAITED, WRONG_JOINS_AWAITED, WRONG],
    requests: { 'columns:account': 5, 'columns:contact': 4, 'entities': 5, 'joinColumns:account': 6, 'joinColumns:contact': 5 }
  },
  {
    kind: 'joinColumns', answer: 'signIn', query: AGGREGATE,
    steps: [AGGREGATE_WRONG, AGGREGATE_WRONG, AGGREGATE_WRONG, AGGREGATE_WRONG, AGGREGATE_WRONG, AGGREGATE_WRONG, AGGREGATE_WRONG, AGGREGATE_WRONG, AGGREGATE_WRONG, AGGREGATE_WRONG, AGGREGATE_WRONG, AGGREGATE_WRONG, AGGREGATE_WRONG],
    requests: { 'columns:account': 5, 'entities': 5 }
  },
  {
    kind: 'hierarchyKeys', answer: 'wait', query: VALID_LISTS,
    steps: [KEYS_AWAITED, VALID, VALID, VALID, KEYS_AWAITED, VALID, VALID, OTHER_KEYS_AWAITED, OTHER_ENV, OTHER_ENV, KEYS_AWAITED, VALID, VALID],
    requests: { 'columns:account': 5, 'columns:contact': 4, 'entities': 5, 'hierarchyKeys:account': 5, 'joinColumns:account': 5, 'joinColumns:contact': 4 }
  },
  {
    kind: 'hierarchyKeys', answer: 'wait', query: WRONG_LISTS,
    steps: [WRONG, WRONG, WRONG, WRONG, WRONG, WRONG, WRONG, WRONG_OTHER_ENV, WRONG_OTHER_ENV, WRONG_OTHER_ENV, WRONG, WRONG, WRONG],
    requests: { 'columns:account': 5, 'columns:contact': 4, 'entities': 5, 'joinColumns:account': 5, 'joinColumns:contact': 4 }
  },
  {
    kind: 'hierarchyKeys', answer: 'wait', query: AGGREGATE,
    steps: [AGGREGATE_WRONG, AGGREGATE_WRONG, AGGREGATE_WRONG, AGGREGATE_WRONG, AGGREGATE_WRONG, AGGREGATE_WRONG, AGGREGATE_WRONG, AGGREGATE_WRONG, AGGREGATE_WRONG, AGGREGATE_WRONG, AGGREGATE_WRONG, AGGREGATE_WRONG, AGGREGATE_WRONG],
    requests: { 'columns:account': 5, 'entities': 5 }
  },
  {
    kind: 'hierarchyKeys', answer: 'fail', query: VALID_LISTS,
    steps: [VALID, VALID, VALID, VALID, VALID, VALID, VALID, OTHER_ENV, OTHER_ENV, OTHER_ENV, VALID, VALID, VALID],
    requests: { 'columns:account': 5, 'columns:contact': 4, 'entities': 5, 'hierarchyKeys:account': 6, 'joinColumns:account': 5, 'joinColumns:contact': 4 }
  },
  {
    kind: 'hierarchyKeys', answer: 'fail', query: WRONG_LISTS,
    steps: [WRONG, WRONG, WRONG, WRONG, WRONG, WRONG, WRONG, WRONG_OTHER_ENV, WRONG_OTHER_ENV, WRONG_OTHER_ENV, WRONG, WRONG, WRONG],
    requests: { 'columns:account': 5, 'columns:contact': 4, 'entities': 5, 'joinColumns:account': 5, 'joinColumns:contact': 4 }
  },
  {
    kind: 'hierarchyKeys', answer: 'fail', query: AGGREGATE,
    steps: [AGGREGATE_WRONG, AGGREGATE_WRONG, AGGREGATE_WRONG, AGGREGATE_WRONG, AGGREGATE_WRONG, AGGREGATE_WRONG, AGGREGATE_WRONG, AGGREGATE_WRONG, AGGREGATE_WRONG, AGGREGATE_WRONG, AGGREGATE_WRONG, AGGREGATE_WRONG, AGGREGATE_WRONG],
    requests: { 'columns:account': 5, 'entities': 5 }
  },
  {
    kind: 'hierarchyKeys', answer: 'signIn', query: VALID_LISTS,
    steps: [KEYS_AWAITED, KEYS_AWAITED, VALID, VALID, KEYS_AWAITED, KEYS_AWAITED, KEYS_AWAITED, OTHER_KEYS_AWAITED, OTHER_KEYS_AWAITED, OTHER_KEYS_AWAITED, KEYS_AWAITED, KEYS_AWAITED, VALID],
    requests: { 'columns:account': 5, 'columns:contact': 4, 'entities': 5, 'hierarchyKeys:account': 6, 'joinColumns:account': 5, 'joinColumns:contact': 4 }
  },
  {
    kind: 'hierarchyKeys', answer: 'signIn', query: WRONG_LISTS,
    steps: [WRONG, WRONG, WRONG, WRONG, WRONG, WRONG, WRONG, WRONG_OTHER_ENV, WRONG_OTHER_ENV, WRONG_OTHER_ENV, WRONG, WRONG, WRONG],
    requests: { 'columns:account': 5, 'columns:contact': 4, 'entities': 5, 'joinColumns:account': 5, 'joinColumns:contact': 4 }
  },
  {
    kind: 'hierarchyKeys', answer: 'signIn', query: AGGREGATE,
    steps: [AGGREGATE_WRONG, AGGREGATE_WRONG, AGGREGATE_WRONG, AGGREGATE_WRONG, AGGREGATE_WRONG, AGGREGATE_WRONG, AGGREGATE_WRONG, AGGREGATE_WRONG, AGGREGATE_WRONG, AGGREGATE_WRONG, AGGREGATE_WRONG, AGGREGATE_WRONG, AGGREGATE_WRONG],
    requests: { 'columns:account': 5, 'entities': 5 }
  }
];

function outcomesOf({ xml, server, events }: { xml: string; server?: ServerBehaviour; events: ParityEvent[] }): Outcome[] {
  const driver = NewDriver.start({ server });
  driver.load(xml);
  return [driver.outcome(), ...events.map(event => {
    driver.apply(event);
    return driver.outcome();
  })];
}

const TIMEOUT = 120_000;

describe('TreeValidationService with lists that are not there', () => {
  describe('each kind of list that is awaited, failed or behind a sign-in', () => {
    for (const kind of ['entities', 'columns', 'joinColumns', 'hierarchyKeys'] as const) {
      for (const answer of ['wait', 'fail', 'signIn'] as const) {
        it(`${kind}: ${answer}`, () => {
          for (const run of RUNS.filter(candidate => candidate.kind === kind && candidate.answer === answer)) {
            const driver = NewDriver.start({ server: { [kind]: answer } });
            const asked: Record<string, number> = {};
            const step = () => {
              driver.takeRequests().forEach(name => asked[name] = (asked[name] ?? 0) + 1);
              return driver.outcome();
            };

            driver.load(run.query);
            const steps = [step(), ...eventsFor(kind, answer).map(event => {
              driver.apply(event);
              return step();
            })];

            steps.forEach((outcome, number) => expect.soft(outcome, `${run.query}, step ${number}`).toEqual(run.steps[number]));
            expect.soft(asked, run.query).toEqual(run.requests);
            TestBed.resetTestingModule();
          }
        }, TIMEOUT);
      }
    }
  });

  describe('what differs from the old validation while an answer is awaited', () => {
    const nameColumn = account(attribute('name="name"'));
    const errorsOf = ({ errors }: Outcome) => Object.fromEntries(errors);

    it('D3: a node with one slow rule shows the errors that are known', () => {
      const steps = outcomesOf({
        xml: account(attribute('name="name" alias="1a"')), server: { columns: 'wait' }, events: []
      });

      expect(errorsOf(steps[0])).toEqual({ 'entity/attribute': [at('alias', expect.stringContaining('Alias must start'))] });
      expect(steps[0]).toEqual(expect.objectContaining({ checking: ['entity/attribute'], canExecute: false }));
    });

    it('D4: a Reload with slow columns waits instead of using the old ones', () => {
      const steps = outcomesOf({
        xml: nameColumn, events: [{ server: { columns: 'wait' } }, { reload: true }]
      });

      expect(steps[2]).toEqual({ errors: [], executeErrors: [], checking: ['entity/attribute'], canExecute: false });
    });

    it('D2: a Reload with a slow entity list has no error on the columns', () => {
      const steps = outcomesOf({
        xml: nameColumn, events: [{ server: { entities: 'wait' } }, { reload: true }]
      });

      expect(steps[2]).toEqual({
        errors: [], executeErrors: [], checking: ['entity', 'entity/attribute'], canExecute: false
      });
    });

    it('D2: a failed check is "checking" again while a Reload is on its way', () => {
      const steps = outcomesOf({
        xml: nameColumn, server: { entities: 'fail' }, events: [{ server: { entities: 'wait' } }, { reload: true }]
      });

      expect(steps[2]).toEqual({
        errors: [], executeErrors: [], checking: ['entity', 'entity/attribute'], canExecute: false
      });
    });
  });

  describe('a list that is asked for again after an edit', () => {
    // D10: the old validation updated the edited node only
    it('is used by every node that needs it', () => {
      const xml = account(contactLink());
      const driver = NewDriver.start({ server: { entities: 'fail' } });
      driver.load(xml);
      driver.apply({ server: {} });
      driver.takeRequests();

      for (const typed of ['accoun', 'account']) {
        driver.edit(tree => setAttributes(tree, indexOf(tree).main!.id, { name: typed }));
      }

      expect(driver.outcome()).toEqual(runs([], []));
      // The link-entity is valid, so its join columns are needed too
      expect(driver.takeRequests()).toContain('joinColumns:contact');
    });
  });
});
