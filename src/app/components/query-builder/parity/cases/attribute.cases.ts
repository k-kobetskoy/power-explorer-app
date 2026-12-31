/** The fields of an attribute: column, alias and the role in an aggregate query. */
import { ActionCase } from '../action-types';
import { accountQuery, attr, el, entity } from './rendered-xml';

const AT = 'entity/attribute';
const plain = (...more: string[]): string => accountQuery(el('attribute', more.join(' ')));
const aggregate = (...more: string[]): string => el('fetch', 'aggregate="true"', entity('account', el('attribute', more.join(' '))));

const revenue = 'name="revenue"';
const createdon = 'name="createdon"';
const byMonth = [createdon, 'groupby="true"', 'dategrouping="month"'];
const byMonthInUtc = [createdon, 'groupby="true"', 'usertimezone="false"', 'dategrouping="month"'];

const change = (name: string, xml: string, action: ActionCase['action'], expected: string): ActionCase => ({
  name,
  xml,
  action,
  expected: { xml: expected, selected: AT },
  undo: [AT],
});

export const attributeCases: ActionCase[] = [
  change('writes the column in one step', accountQuery(attr('')), { write: 'name', on: AT, text: 'revenue' }, plain(revenue)),
  change('picks the column', accountQuery(attr('')), { pick: 'name', on: AT, option: 'revenue' }, plain(revenue)),
  change('clears the column with its button', plain(revenue), { clear: 'name', on: AT }, accountQuery(attr(''))),
  change('writes the alias in one step', plain(revenue), { write: 'alias', on: AT, text: 'sales' }, plain(revenue, 'alias="sales"')),
  change('clears the alias with its button', plain(revenue, 'alias="sales"'), { clear: 'alias', on: AT }, plain(revenue)),

  // ---- Role ----
  change('groups by the column', aggregate(revenue), { pick: 'role', on: AT, option: 'groupby' }, aggregate(revenue, 'groupby="true"')),
  change('sets a function', aggregate(revenue), { pick: 'role', on: AT, option: 'sum' }, aggregate(revenue, 'aggregate="sum"')),
  change('takes Group by and its date fields away for a function', aggregate(...byMonthInUtc),
    { pick: 'role', on: AT, option: 'count' }, aggregate(createdon, 'aggregate="count"')),
  change('takes the function and Distinct away for Group by', aggregate(revenue, 'aggregate="countcolumn"', 'distinct="true"'),
    { pick: 'role', on: AT, option: 'groupby' }, aggregate(revenue, 'groupby="true"')),
  change('takes Distinct away for a function that is not countcolumn', aggregate(revenue, 'aggregate="countcolumn"', 'distinct="true"'),
    { pick: 'role', on: AT, option: 'sum' }, aggregate(revenue, 'aggregate="sum"')),
  change('takes the role away with None when the query is not aggregate', plain(revenue, 'aggregate="sum"'),
    { pick: 'role', on: AT, option: '' }, plain(revenue)),
  change('counts distinct values', aggregate(revenue, 'aggregate="countcolumn"'),
    { check: 'distinct', on: AT }, aggregate(revenue, 'aggregate="countcolumn"', 'distinct="true"')),
  change('counts all values again', aggregate(revenue, 'aggregate="countcolumn"', 'distinct="true"'),
    { check: 'distinct', on: AT }, aggregate(revenue, 'aggregate="countcolumn"')),

  // ---- Date grouping and time zone ----
  change('sets the date grouping', aggregate(createdon, 'groupby="true"'), { pick: 'dategrouping', on: AT, option: 'month' }, aggregate(...byMonth)),
  change('takes the time zone away with the date grouping', aggregate(...byMonthInUtc),
    { pick: 'dategrouping', on: AT, option: '' }, aggregate(createdon, 'groupby="true"')),
  change('sets UTC', aggregate(...byMonth), { pick: 'usertimezone', on: AT, option: 'utc' }, aggregate(...byMonthInUtc)),
  change('sets the time zone of the user', aggregate(...byMonthInUtc),
    { pick: 'usertimezone', on: AT, option: 'default' }, aggregate(...byMonth)),

  change('takes the suggested alias', aggregate(revenue, 'aggregate="sum"'),
    { useSuggestedAlias: true, on: AT }, aggregate(revenue, 'alias="revenue_sum"', 'aggregate="sum"')),
];
