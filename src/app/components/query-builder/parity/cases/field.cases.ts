/**
 * What only a field can do: typing letter by letter, leaving the field or Enter, the speed of the user and two picks
 * without leaving a list. Commands of the new model have no counterpart for most of these.
 */
import { ActionCase } from '../action-types';
import { accountQuery, attr, condition, filter, link } from './rendered-xml';

const ATTRIBUTE = 'entity/attribute';
const CONDITION = 'entity/filter/condition';
const LINK = 'entity/link-entity';

const contact = 'name="contact" from="parentcustomerid" to="accountid"';
const linked = (attributes: string): string => accountQuery(link(attributes));
const conditionQuery = (attributes: string): string => accountQuery(filter(condition(attributes)));
const columns = (...names: string[]): string => accountQuery(...names.map(name => attr(name)));

export const fieldCases: ActionCase[] = [
  {
    name: 'makes a new step when the field is left and typed into again',
    xml: accountQuery(attr('name')),
    before: [{ write: 'alias', on: ATTRIBUTE, text: 'a' }],
    action: { write: 'alias', on: ATTRIBUTE, text: 'ab' },
    expected: { xml: accountQuery(attr('name', 'alias="ab"')), selected: ATTRIBUTE },
    undo: [ATTRIBUTE],
  },
  {
    name: 'takes a typed entity of a link with Enter',
    xml: linked(''),
    action: { write: 'name', on: LINK, text: 'contact', enter: true },
    expected: { xml: linked('name="contact"'), selected: LINK },
    undo: [LINK],
  },
  {
    name: 'starts over when another column is typed and taken with Enter',
    xml: conditionQuery('attribute="name" operator="ne" value="a"'),
    action: { write: 'attribute', on: CONDITION, text: 'description', enter: true },
    expected: { xml: conditionQuery('attribute="description" operator="eq"'), selected: CONDITION },
    undo: [{ xml: conditionQuery('attribute="description" operator="ne" value="a"'), selected: CONDITION }, CONDITION],
    redo: [{ xml: conditionQuery('attribute="description" operator="ne" value="a"'), selected: CONDITION }, CONDITION],
    quirk: 'D6',
  },
  {
    name: 'empties the entity of a link and types another one',
    xml: linked(contact),
    action: { write: 'name', on: LINK, text: 'lead', emptyFirst: true },
    expected: { xml: linked('name="lead"'), selected: LINK },
    // The empty field takes the entity away at once, the new name comes when the field is left
    undo: [{ xml: linked(''), selected: LINK }, LINK],
    redo: [{ xml: linked(''), selected: LINK }, LINK],
    quirk: 'D6',
  },
  {
    name: 'leaves a column name right after the last letter',
    xml: columns(''),
    action: { writeAndLeaveAtOnce: 'name', on: ATTRIBUTE, text: 'name' },
    expected: { xml: columns('name'), selected: ATTRIBUTE },
    // The last letter arrives after the field was left, as a step of its own
    undo: [{ xml: columns('nam'), selected: ATTRIBUTE }, ATTRIBUTE],
    redo: [{ xml: columns('nam'), selected: ATTRIBUTE }, ATTRIBUTE],
    quirk: 'D6',
  },
  {
    name: 'picks two columns in one list',
    xml: columns(''),
    action: { pickTwo: 'name', on: ATTRIBUTE, options: ['name', 'revenue'] },
    expected: { xml: columns('revenue'), selected: ATTRIBUTE },
    // One Undo takes both picks back
    undo: [ATTRIBUTE],
    quirk: 'D7',
  },
  {
    name: 'misses a name put in right before Undo, and undoes the step before it',
    xml: columns(''),
    before: [{ add: 'order', to: 'entity' }],
    action: { writeThen: 'undo', field: 'name', on: ATTRIBUTE, text: 'name' },
    // Undo takes the step before: the order goes and the name is lost
    expected: { xml: columns(''), selected: 'entity' },
    quirk: 'D8',
  },
  {
    name: 'loses a name put in right before the key of Parse',
    xml: columns(''),
    action: { writeThen: 'parse-key', field: 'name', on: ATTRIBUTE, text: 'name' },
    expected: { xml: columns(''), selected: ATTRIBUTE },
    quirk: 'D8',
  },
];
