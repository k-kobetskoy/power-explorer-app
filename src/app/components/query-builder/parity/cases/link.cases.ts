/** The fields of a link-entity, the relationship picks and the N:N pair. */
import { Action, ActionCase } from '../action-types';
import { HISTORY_SELECTION } from './quirks';
import { accountQuery, attr, link } from './rendered-xml';

const AT = 'entity/link-entity';
const UNDER = 'entity/link-entity/link-entity';

const linked = (attributes: string, ...children: string[]): string => accountQuery(link(attributes, ...children));

const change = (name: string, xml: string, action: Action, expected: string): ActionCase => ({
  name,
  xml,
  action,
  expected: { xml: expected, selected: AT },
  undo: [AT],
});

const contact = 'name="contact" from="parentcustomerid" to="accountid"';
const leadPair = 'name="accountlead" from="accountid" to="accountid" intersect="true"';
const toLead = link('name="lead" from="leadid" to="leadid"');
const campaignPair = 'name="accountcampaign" from="accountid" to="accountid" intersect="true"';
const toCampaign = link('name="campaign" from="campaignid" to="campaignid"');
const pair = linked(leadPair, toLead);
const fullname = attr('fullname');

export const linkCases: ActionCase[] = [
  // ---- Entity ----
  change('writes the entity of the link in one step', linked(''), { write: 'name', on: AT, text: 'contact' }, linked('name="contact"')),
  change('picks the entity of the link', linked(''), { pick: 'name', on: AT, option: 'contact' }, linked('name="contact"')),
  change('clears From and To when another entity is picked', linked(contact), { pick: 'name', on: AT, option: 'lead' },
    linked('name="lead"')),
  change('clears From and To together with the entity', linked(contact), { clear: 'name', on: AT }, linked('')),
  {
    name: 'ignores a name that is not an entity',
    xml: linked(contact),
    action: { write: 'name', on: AT, text: 'nothing' },
    expected: { xml: linked(contact), selected: AT },
    undo: [],
  },
  {
    name: 'makes no step when the list of entities changes its kind',
    xml: linked(contact),
    action: { listEntities: 'all', on: AT },
    expected: { xml: linked(contact), selected: AT },
    undo: [],
  },

  // ---- From, To, alias, link type ----
  change('writes From in one step', linked('name="contact"'), { write: 'from', on: AT, text: 'parentcustomerid' },
    linked('name="contact" from="parentcustomerid"')),
  change('picks From', linked('name="contact"'), { pick: 'from', on: AT, option: 'parentcustomerid' },
    linked('name="contact" from="parentcustomerid"')),
  change('writes To in one step', linked('name="contact" from="parentcustomerid"'), { write: 'to', on: AT, text: 'accountid' },
    linked(contact)),
  change('picks To', linked('name="contact" from="parentcustomerid"'), { pick: 'to', on: AT, option: 'accountid' }, linked(contact)),
  change('clears From', linked(contact), { clear: 'from', on: AT }, linked('name="contact" to="accountid"')),
  change('clears To', linked(contact), { clear: 'to', on: AT }, linked('name="contact" from="parentcustomerid"')),
  change('writes the alias in one step', linked(contact), { write: 'alias', on: AT, text: 'people' }, linked(`${contact} alias="people"`)),
  change('clears the alias', linked(`${contact} alias="people"`), { clear: 'alias', on: AT }, linked(contact)),
  change('picks the link type', linked(contact), { pick: 'link-type', on: AT, option: 'outer' }, linked(`${contact} link-type="outer"`)),
  change('takes the link type away with Default', linked(`${contact} link-type="outer"`), { pick: 'link-type', on: AT, option: '' },
    linked(contact)),
  change('turns Intersect on',linked(contact), { check: 'intersect', on: AT }, linked(`${contact} intersect="true"`)),
  change('turns Intersect off', linked(`${contact} intersect="true"`), { check: 'intersect', on: AT }, linked(contact)),
  change('turns Visible on', linked(contact), { check: 'visible', on: AT }, linked(`${contact} visible="true"`)),

  // ---- Relationships ----
  change('picks a 1:N relationship in one step', linked(''), { pickRelation: 'contact_customer_accounts', on: AT }, linked(contact)),
  change('picks an N:1 relationship in one step', linked(''), { pickRelation: 'account_primary_contact', on: AT },
    linked('name="contact" from="contactid" to="primarycontactid"')),
  {
    name: 'gets back From and To of the relationship the user left',
    xml: linked(contact),
    before: [{ write: 'from', on: AT, text: 'fullname' }],
    action: { restoreRelation: true, on: AT },
    expected: { xml: linked(contact), selected: AT },
    undo: [AT],
  },

  // ---- N:N pair ----
  {
    name: 'puts the intersect link above the node for an N:N relationship, in one step',
    xml: linked('', fullname),
    action: { pickRelation: 'accountleads', on: AT },
    expected: { xml: linked(leadPair, link('name="lead" from="leadid" to="leadid"', fullname)), selected: UNDER },
    undo: [AT],
    redo: [AT],
    quirk: HISTORY_SELECTION,
  },
  {
    name: 'gives outer to both links of a new pair',
    xml: linked('link-type="outer"'),
    action: { pickRelation: 'accountleads', on: AT },
    expected: {
      xml: linked('name="accountlead" from="accountid" to="accountid" link-type="outer" intersect="true"',
        link('name="lead" from="leadid" to="leadid" link-type="outer"')),
      selected: UNDER,
    },
    undo: [AT],
    redo: [AT],
    quirk: HISTORY_SELECTION,
  },
  {
    name: 'moves another link type to the intersect link of a new pair',
    xml: linked('link-type="inner"'),
    action: { pickRelation: 'accountleads', on: AT },
    expected: { xml: linked('name="accountlead" from="accountid" to="accountid" link-type="inner" intersect="true"', toLead), selected: UNDER },
    undo: [AT],
    redo: [AT],
    quirk: HISTORY_SELECTION,
  },
  {
    name: 'changes both links to another pair in one step',
    xml: pair,
    action: { pickRelation: 'accountcampaigns', on: AT },
    expected: { xml: linked(campaignPair, toCampaign), selected: UNDER },
    undo: [AT],
    redo: [AT],
    quirk: HISTORY_SELECTION,
  },
  {
    name: 'adds the missing link to the target when the pair changes',
    xml: linked(leadPair),
    before: [{ pickRelation: 'accountleads', on: AT }],
    action: { pickRelation: 'accountcampaigns', on: AT },
    expected: { xml: linked(campaignPair, toCampaign), selected: UNDER },
    undo: [AT],
    redo: [AT],
    quirk: HISTORY_SELECTION,
  },
  {
    name: 'adds the link to the target of a pair',
    xml: linked(leadPair),
    action: { addTargetLink: true, on: AT },
    expected: { xml: pair, selected: UNDER },
    undo: [AT],
  },
  {
    name: 'takes the empty target link away with the pair',
    xml: pair,
    action: { pick: 'name', on: AT, option: 'contact' },
    expected: { xml: linked('name="contact"'), selected: AT },
    // Undo selects the link that comes back
    undo: [UNDER],
    quirk: HISTORY_SELECTION,
  },
  {
    name: 'keeps a target link that has something in it',
    xml: linked(leadPair, link('name="lead" from="leadid" to="leadid"', fullname)),
    action: { pick: 'name', on: AT, option: 'contact' },
    expected: { xml: linked('name="contact"', link('name="lead" from="leadid" to="leadid"', fullname)), selected: AT },
    undo: [AT],
  },
  {
    name: 'breaks the pair when the entity is cleared',
    xml: pair,
    action: { clear: 'name', on: AT },
    expected: { xml: linked(''), selected: AT },
    undo: [UNDER],
    quirk: HISTORY_SELECTION,
  },
  {
    name: 'breaks the pair when another relationship is picked',
    xml: pair,
    action: { pickRelation: 'contact_customer_accounts', on: AT },
    expected: { xml: linked(contact), selected: AT },
    undo: [UNDER],
    quirk: HISTORY_SELECTION,
  },
];
