import { columnSetOf } from './column-identity';
import { buildColumnPlanFromText } from './column-plan-from-text';
import { shapeResult } from './shape-result';

describe('column identity', () => {
  const plan = (xml: string) => buildColumnPlanFromText(xml, 'account');
  const account = (content: string, fetch = '') => plan(`<fetch ${fetch}><entity name="account">${content}</entity></fetch>`);
  const contact = (alias: string, content: string, type = 'outer') =>
    `<link-entity name="contact" from="contactid" to="primarycontactid" link-type="${type}"${alias ? ` alias="${alias}"` : ''}>${content}</link-entity>`;
  const attribute = (name: string) => `<attribute name="${name}" />`;
  const ids = (columnPlan: ReturnType<typeof plan>, rows: object[]) => {
    const { header } = shapeResult(rows, columnPlan, new Map(), '');
    return Object.fromEntries(Object.entries(header).map(([key, column]) => [key, column.id]));
  };

  it('is the same set whatever the order, the conditions, the sorting and top', () => {
    const first = account(attribute('name') + attribute('revenue') + contact('', attribute('fullname')) + contact('boss', attribute('email')));
    const second = account(contact('boss', attribute('email'), 'inner') + contact('', attribute('fullname')) +
      attribute('revenue') + attribute('name') +
      '<order attribute="name" /><filter><condition attribute="name" operator="not-null" /></filter>', 'top="5"');

    expect(columnSetOf(second)).toBe(columnSetOf(first));
  });

  it('is another set with another attribute, alias, aggregate or link', () => {
    const base = columnSetOf(account(attribute('name')));
    const others = [
      account(attribute('name') + attribute('revenue')),
      account('<attribute name="name" alias="title" />'),
      account('<attribute name="name" alias="name" aggregate="count" />', 'aggregate="true"'),
      account(attribute('name') + contact('', attribute('fullname'))),
      plan(`<fetch><entity name="lead">${attribute('name')}</entity></fetch>`)
    ];

    expect(others.map(columnSetOf)).not.toContain(base);
  });

  it('keeps the name of a column of an unaliased link when a later page gives it a value', () => {
    const columnPlan = account(attribute('name') + contact('', attribute('fullname')));

    const empty = ids(columnPlan, [{ name: 'A' }]);
    const filled = ids(columnPlan, [{ name: 'A' }, { name: 'B', 'contact1.fullname': 'Ann' }]);

    expect(Object.keys(empty)).toEqual(['name', 'contact#1.fullname']);
    expect(Object.keys(filled)).toEqual(['name', 'contact1.fullname']);
    expect(filled['contact1.fullname']).toBe(empty['contact#1.fullname']);
  });

  it('names the columns of two unaliased links of one table alike whatever their order', () => {
    const name = contact('', attribute('fullname'));
    const mail = contact('', attribute('email'));
    const row = [{ 'contact1.fullname': 'Ann', 'contact2.email': 'a@example.com' }];

    const first = ids(account(name + mail), row);
    const second = ids(account(mail + name), [{ 'contact2.fullname': 'Ann', 'contact1.email': 'a@example.com' }]);

    expect(second['contact2.fullname']).toBe(first['contact1.fullname']);
    expect(second['contact1.email']).toBe(first['contact2.email']);
    expect(second['contact2.fullname']).not.toBe(second['contact1.email']);
  });

  it('gives every column of a result its own name', () => {
    const rows = [{ accountid: '1', name: 'A', extra: 'x', 'contact1.fullname': 'Ann' }];
    const found = Object.values(ids(account('<all-attributes />' + contact('', '<all-attributes />')), rows));

    expect(new Set(found).size).toBe(found.length);
    expect(found.length).toBe(4);
  });
});
