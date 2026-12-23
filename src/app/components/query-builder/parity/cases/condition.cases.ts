/** The fields of a condition and of its values: column, entity, operator, value, list of values and pair. */
import { Action, ActionCase } from '../action-types';
import { HISTORY_SELECTION } from './quirks';
import { accountQuery, condition, filter, link, value } from './rendered-xml';

const AT = 'entity/filter/condition';
const VALUE = 'entity/filter/condition/value';

const query = (attributes: string, ...children: string[]): string => accountQuery(filter(condition(attributes, ...children)));
const contactLink = link('name="contact" from="contactid" to="primarycontactid" alias="c"');
const linked = (attributes: string): string => accountQuery(contactLink, filter(condition(attributes)));
const list = (...texts: string[]): string[] => texts.map(value);

const change = (name: string, xml: string, action: Action, expected: string): ActionCase => ({
  name,
  xml,
  action,
  expected: { xml: expected, selected: AT },
  undo: [AT],
});

// The history selects the first node that a step brings back, so these two move from the condition to a value node
const changeBringingBack = (name: string, xml: string, action: Action, expected: string): ActionCase =>
  ({ ...change(name, xml, action, expected), undo: [VALUE], quirk: HISTORY_SELECTION });

const changeAdding = (name: string, xml: string, action: Action, expected: string): ActionCase =>
  ({ ...change(name, xml, action, expected), redo: [VALUE], quirk: HISTORY_SELECTION });

const changeValues = (name: string, xml: string, action: Action, expected: string, undone: string, redone: string): ActionCase =>
  ({ ...change(name, xml, action, expected), undo: [undone], redo: [redone], quirk: HISTORY_SELECTION });

const unchanged = (name: string, xml: string, action: Action): ActionCase => ({
  name,
  xml,
  action,
  expected: { xml, selected: AT },
  undo: [],
});

const eqName = 'attribute="name" operator="eq" value="a"';
const number = 'attribute="numberofemployees"';
const industry = 'attribute="industrycode"';
const between = `${number} operator="between"`;
/** A value node whose text was erased. A value node that never had a text is `<value />`. */
const emptied = '<value></value>';

export const conditionCases: ActionCase[] = [
  // ---- Column ----
  change('picks the column of a new condition', query('operator="eq"'), { pick: 'attribute', on: AT, option: 'name' },
    query('attribute="name" operator="eq"')),
  change('starts over with operator and value when another column is picked', query('attribute="name" operator="ne" value="a"'),
    { pick: 'attribute', on: AT, option: 'description' }, query('attribute="description" operator="eq"')),
  {
    name: 'takes the value nodes away when another column is picked',
    xml: query('attribute="name" operator="in"', ...list('a', 'b')),
    action: { pick: 'attribute', on: AT, option: 'description' },
    expected: { xml: query('attribute="description" operator="eq"'), selected: AT },
    // Undo and Redo select the first node that comes back
    undo: [VALUE],
    quirk: HISTORY_SELECTION,
  },
  change('takes operator and value away with the column', query('attribute="name" operator="ne" value="a"'), { clear: 'attribute', on: AT },
    query('operator="eq"')),
  change('keeps operator and value when the previous name was not a column', query('attribute="nme" operator="ne" value="a"'),
    { pick: 'attribute', on: AT, option: 'name' }, query('attribute="name" operator="ne" value="a"')),
  change('keeps operator and value for a typed name that is not a column', query('attribute="name" operator="ne" value="a"'),
    { write: 'attribute', on: AT, text: 'nme' }, query('attribute="nme" operator="ne" value="a"')),
  {
    name: 'starts over when another column is typed',
    xml: query('attribute="name" operator="ne" value="a"'),
    action: { write: 'attribute', on: AT, text: 'description' },
    expected: { xml: query('attribute="description" operator="eq"'), selected: AT },
    // The letters are one step, operator and value go in a second step when the field is left
    undo: [{ xml: query('attribute="description" operator="ne" value="a"'), selected: AT }, AT],
    redo: [{ xml: query('attribute="description" operator="ne" value="a"'), selected: AT }, AT],
    quirk: 'D6',
  },

  // ---- Entity ----
  change('picks the entity of the condition column', linked('attribute="fullname" operator="eq"'), { pick: 'entityname', on: AT, option: 'c' },
    linked('entityname="c" attribute="fullname" operator="eq"')),
  change('takes the entity of the condition column away', linked('entityname="c" attribute="fullname" operator="eq"'),
    { pick: 'entityname', on: AT, option: '' }, linked('attribute="fullname" operator="eq"')),

  // ---- Operator ----
  change('keeps the value for another operator with one value', query(eqName), { pick: 'operator', on: AT, option: 'ne' },
    query('attribute="name" operator="ne" value="a"')),
  change('takes the value away for an operator without one', query(eqName), { pick: 'operator', on: AT, option: 'null' },
    query('attribute="name" operator="null"')),
  change('adds an empty value back for an operator with one', query('attribute="name" operator="null"'),
    { pick: 'operator', on: AT, option: 'eq' }, query('attribute="name" operator="eq"')),
  change('takes the value away for a list operator', query(eqName), { pick: 'operator', on: AT, option: 'in' },
    query('attribute="name" operator="in"')),
  change('keeps the list between In and Not In', query('attribute="name" operator="in"', ...list('a', 'b')),
    { pick: 'operator', on: AT, option: 'not-in' }, query('attribute="name" operator="not-in"', ...list('a', 'b'))),
  changeBringingBack('takes the list away for an operator with one value', query('attribute="name" operator="in"', ...list('a', 'b')),
    { pick: 'operator', on: AT, option: 'eq' }, query('attribute="name" operator="eq"')),
  change('keeps the compared column for an operator that compares', query('attribute="name" operator="eq" valueof="description"'),
    { pick: 'operator', on: AT, option: 'ne' }, query('attribute="name" operator="ne" valueof="description"')),
  change('takes the compared column away for an operator that cannot compare', query('attribute="name" operator="eq" valueof="description"'),
    { pick: 'operator', on: AT, option: 'like' }, query('attribute="name" operator="like"')),

  // ---- Value or column ----
  change('compares with a column instead of the value', query(eqName), { compareWith: 'column', on: AT },
    query('attribute="name" operator="eq"')),
  change('compares with a value instead of the column', query('attribute="name" operator="eq" valueof="description"'),
    { compareWith: 'value', on: AT }, query('attribute="name" operator="eq"')),
  change('writes the compared column in one step', query('attribute="name" operator="eq" valueof=""'),
    { write: 'valueof', on: AT, text: 'description' }, query('attribute="name" operator="eq" valueof="description"')),
  change('picks the compared column', query('attribute="name" operator="eq" valueof=""'), { pick: 'valueof', on: AT, option: 'description' },
    query('attribute="name" operator="eq" valueof="description"')),
  change('clears the compared column', query('attribute="name" operator="eq" valueof="description"'), { clear: 'valueof', on: AT },
    query('attribute="name" operator="eq"')),
  change('leaves the column mode that the operator cannot use', query('attribute="name" operator="like" valueof="description"'),
    { clear: 'valueof', on: AT }, query('attribute="name" operator="like"')),

  // ---- One value ----
  change('writes a text value in one step', query('attribute="name" operator="eq"'), { write: 'value', on: AT, text: 'Contoso' },
    query('attribute="name" operator="eq" value="Contoso"')),
  change('clears a text value', query(eqName), { clear: 'value', on: AT }, query('attribute="name" operator="eq"')),
  change('writes a number in one step', query(`${number} operator="gt"`), { write: 'value', on: AT, text: '100' },
    query(`${number} operator="gt" value="100"`)),
  change('picks a date', query('attribute="createdon" operator="on"'), { write: 'value', on: AT, text: '2024-05-17' },
    query('attribute="createdon" operator="on" value="2024-05-17"')),
  change('picks a Boolean value', query('attribute="donotemail" operator="eq"'), { pick: 'value', on: AT, option: '1' },
    query('attribute="donotemail" operator="eq" value="1"')),
  change('picks a choice', query(`${industry} operator="eq"`), { pick: 'value', on: AT, option: '2' },
    query(`${industry} operator="eq" value="2"`)),
  change('picks a state', query('attribute="statecode" operator="eq"'), { pick: 'value', on: AT, option: '1' },
    query('attribute="statecode" operator="eq" value="1"')),
  change('clears a picked choice', query(`${industry} operator="eq" value="2"`), { clear: 'value', on: AT },
    query(`${industry} operator="eq"`)),
  {
    name: 'writes the text of a value node in one step',
    xml: query('attribute="name" operator="in"', ...list('a')),
    action: { write: 'text', on: VALUE, text: 'Contoso' },
    expected: { xml: query('attribute="name" operator="in"', ...list('Contoso')), selected: VALUE },
    undo: [VALUE],
  },

  // ---- List of values ----
  changeAdding('adds typed values in one step', query('attribute="name" operator="in"'), { addValues: 'a, b', on: AT },
    query('attribute="name" operator="in"', ...list('a', 'b'))),
  changeValues('leaves out repeated values, whatever the case', query('attribute="name" operator="in"', ...list('a')),
    { addValues: 'A, b, B', on: AT }, query('attribute="name" operator="in"', ...list('a', 'b')), VALUE, `${VALUE}[1]`),
  changeAdding('adds a pasted list in one step, keeping commas in a value', query('attribute="name" operator="in"'),
    { pasteValues: 'a, b\nc\td', on: AT }, query('attribute="name" operator="in"', ...list('a, b', 'c', 'd'))),
  changeValues('removes one value', query('attribute="name" operator="in"', ...list('a', 'b', 'c')), { removeValue: 1, on: AT },
    query('attribute="name" operator="in"', ...list('a', 'c')), `${VALUE}[1]`, VALUE),
  changeBringingBack('removes all values in one step', query('attribute="name" operator="in"', ...list('a', 'b', 'c')), { removeAllValues: true, on: AT },
    query('attribute="name" operator="in"')),
  changeAdding('checks a choice of In', query(`${industry} operator="in"`), { toggleOption: '2', on: AT },
    query(`${industry} operator="in"`, ...list('2'))),
  changeBringingBack('unchecks a choice of In', query(`${industry} operator="in"`, ...list('1', '2')), { toggleOption: '1', on: AT },
    query(`${industry} operator="in"`, ...list('2'))),

  // ---- Pair ----
  changeAdding('writes the first value of Between', query(between), { writeFirst: '1', on: AT }, query(between, ...list('1'))),
  changeAdding('writes the second value of Between after an empty first one', query(between), { writeSecond: '9', on: AT },
    query(between, ...list('', '9'))),
  changeValues('changes the second value of Between in one step', query(between, ...list('1', '9')), { writeSecond: '20', on: AT },
    query(between, ...list('1', '20')), `${VALUE}[1]`, `${VALUE}[1]`),
  {
    name: 'writes the first word of an empty Between',
    xml: query(between),
    action: { writeFirst: '100', on: AT },
    expected: { xml: query(between, ...list('100')), selected: AT },
    // The first letter makes the value node, the other letters are a second step
    undo: [{ xml: query(between, ...list('1')), selected: VALUE }, AT],
    redo: [{ xml: query(between, ...list('1')), selected: VALUE }, VALUE],
    quirk: 'D6',
  },
  {
    name: 'empties the only value of Between and leaves the pair',
    xml: query(between, ...list('1')),
    action: { emptyPair: true, on: AT },
    expected: { xml: query(between), selected: AT },
    // The text goes first, the empty value node goes when the pair is left
    undo: [{ xml: query(between, emptied), selected: VALUE }, VALUE],
    redo: [{ xml: query(between, emptied), selected: VALUE }, AT],
    quirk: 'D6',
  },
  {
    name: 'drops the empty value at the end when the pair is left',
    xml: query(between, ...list('1', '9')),
    before: [{ writeSecond: '', on: AT }],
    action: { leavePair: true, on: AT },
    expected: { xml: query(between, ...list('1')), selected: AT },
    undo: [`${VALUE}[1]`],
    redo: [VALUE],
    quirk: HISTORY_SELECTION,
  },
  unchanged('keeps an empty value of a pair that nobody edited', query(between, ...list('1', '')), { leavePair: true, on: AT }),
  changeAdding('pastes both values of Between in one step', query(between), { pastePair: '1\n9', on: AT }, query(between, ...list('1', '9'))),
  unchanged('refuses a paste of three values into the pair', query(between, ...list('1', '9')), { pastePair: '2\n3\n4', on: AT }),
  changeValues('removes the values beyond the pair', query(between, ...list('1', '9', '20', '30')), { removeExtraValues: true, on: AT },
    query(between, ...list('1', '9')), `${VALUE}[2]`, `${VALUE}[1]`),
];
