import { NodeTag } from '../models/node-types';
import { createNode } from './model-node';
import { LabelPart, labelOf } from './node-label';

type Attributes = Record<string, string>;

const whole = (text: string): LabelPart[] => [{ text }];
const owned = (owner: string, rest: string): LabelPart[] => [{ text: owner, kind: 'owner' }, { text: rest, kind: 'rest' }];
const muted = (text: string): LabelPart => ({ text, kind: 'muted' });

const CASES: [NodeTag, Attributes, string, LabelPart[]?][] = [
  ['fetch', {}, 'Fetch'],
  ['fetch', { top: '50' }, 'Top:50'],
  ['fetch', { top: '' }, 'Fetch'],
  // Two hidden values leave the space between them: the tree showed a blank label before, and still does
  ['fetch', { distinct: 'false', aggregate: '0' }, ' '],
  ['fetch', { top: '1', count: '2', returntotalrecordcount: 'true', aggregate: '1', distinct: 'true', page: '3' }, 'Top:1 Cnt:2 Trc Aggregate Dst Pg:3'],
  ['fetch', { datasource: 'retained', version: '1.0' }, 'Fetch'],
  ['entity', {}, 'Entity'],
  ['entity', { name: 'account' }, 'account'],
  ['entity', { name: 'account', alias: 'a' }, 'account (a)'],
  ['entity', { name: '', alias: 'a' }, ' (a)'],
  ['all-attributes', {}, 'All Attributes'],
  ['attribute', {}, 'Attribute'],
  ['attribute', { name: ' name ' }, 'name'],
  ['attribute', { name: 'name', alias: 'n' }, 'name (n)', [{ text: 'name' }, { text: ' (n)' }]],
  ['attribute', { alias: 'n' }, '(n)'],
  ['attribute', { name: 'revenue', alias: 'revenue_sum', aggregate: 'sum' }, 'revenue · sum (revenue_sum)',
    [{ text: 'revenue' }, muted(' · sum'), { text: ' (revenue_sum)' }]],
  ['attribute', { name: 'accountid', aggregate: 'countcolumn', distinct: 'true' }, 'accountid · countcolumn distinct',
    [{ text: 'accountid' }, muted(' · countcolumn distinct')]],
  ['attribute', { name: 'createdon', groupby: 'true', dategrouping: 'fiscal-period', usertimezone: '0' }, 'createdon · by fiscal period UTC',
    [{ text: 'createdon' }, muted(' · by fiscal period UTC')]],
  ['attribute', { name: 'ownerid', groupby: '1' }, 'ownerid · grouped', [{ text: 'ownerid' }, muted(' · grouped')]],
  ['attribute', { distinct: 'true' }, 'distinct', [muted('distinct')]],
  ['attribute', { name: 'name', aggregate: 'false', groupby: 'false' }, 'name'],
  ['attribute', { name: 'name', aggregate: '0' }, 'name'],
  ['link-entity', {}, 'Link Entity'],
  ['link-entity', { name: 'contact', from: 'contactid', to: 'primarycontactid' }, 'contact'],
  ['link-entity', { name: 'contact', 'link-type': 'outer', intersect: 'true', alias: 'c' }, 'contact outer M:M (c)'],
  ['filter', {}, 'and'],
  ['filter', { type: '' }, 'and'],
  ['filter', { type: 'or', isquickfindfields: 'true' }, 'or'],
  ['condition', {}, 'Condition'],
  ['condition', { attribute: 'name', operator: 'eq', value: 'x' }, 'name eq x'],
  ['condition', { attribute: 'name', operator: 'eq', value: '' }, 'name eq '],
  ['condition', { entityname: 'c', attribute: 'lastname', operator: 'eq', value: 'x' }, 'c.lastname eq x', owned('c', '.lastname eq x')],
  ['condition', { entityname: 'c', operator: 'eq' }, 'c.? eq', owned('c', '.? eq')],
  ['condition', { entityname: 'c', attribute: '' }, 'c.?', owned('c', '.?')],
  ['condition', { entityname: '', attribute: 'name' }, ' name'],
  ['condition', { attribute: 'a', operator: 'eq', valueof: 'b' }, 'a eq b'],
  ['value', {}, 'Value'],
  ['value', { valuenodeinnertext: 'abc' }, 'abc'],
  ['order', {}, 'Order'],
  ['order', { attribute: 'name', descending: 'true' }, 'name Desc'],
  ['order', { attribute: 'name', descending: 'false' }, 'name '],
  ['order', { alias: 'total' }, 'total'],
  ['order', { entityname: 'c', attribute: 'name' }, 'c.name', owned('c', '.name')],
  ['order', { entityname: 'c', alias: 'total' }, 'c.total', owned('c', '.total')],
  ['order', { entityname: 'c' }, 'c.?', owned('c', '.?')],
];

const modelNode = (tag: NodeTag, attributes: Attributes) =>
  createNode('node', tag, { attributes: Object.entries(attributes).map(([name, value]) => ({ name, value })) });

describe('labelOf', () => {
  for (const [tag, attributes, text, parts = whole(text)] of CASES) {
    it(`labels <${tag}> with ${JSON.stringify(attributes)}`, () => {
      expect(labelOf(modelNode(tag, attributes))).toEqual({ text, parts });
    });
  }

  it('makes the label of a node once', () => {
    const node = modelNode('entity', { name: 'account' });

    expect(labelOf(node)).toBe(labelOf(node));
  });
});
