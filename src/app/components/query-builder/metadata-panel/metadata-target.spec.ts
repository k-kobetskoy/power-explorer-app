import { ModelNode } from '../core/model-node';
import { parse } from '../core/parse';
import { indexOf } from '../core/tree-index';
import { NodeTag } from '../models/node-types';
import { metadataTargetOf } from './metadata-target';

describe('metadataTargetOf', () => {
  let ids = 0;

  function treeOf(xml: string): ModelNode {
    const result = parse(xml, { unknownAttributes: 'warning', newId: () => `n${++ids}` });
    expect('tree' in result).toBe(true);
    return (result as { tree: ModelNode }).tree;
  }

  const nth = (tree: ModelNode, tag: NodeTag, at = 0): ModelNode => indexOf(tree).nodes.filter(node => node.tag === tag)[at];

  function targetOf(xml: string, tag: NodeTag, at = 0) {
    const tree = treeOf(xml);
    const { kind, table, column } = metadataTargetOf(tree, nth(tree, tag, at).id);
    return { kind, table, column };
  }

  const table = (name: string | null) => ({ kind: 'table', table: name, column: null });
  const column = (tableName: string | null, name: string | null) => ({ kind: 'column', table: tableName, column: name });

  const QUERY = '<fetch><entity name="account"><all-attributes/><attribute name="name"/><order attribute="revenue"/>'
    + '<filter><condition attribute="industrycode" operator="in"><value>1</value></condition>'
    + '<condition entityname="pc" attribute="fullname" operator="null"/></filter>'
    + '<link-entity name="contact" from="contactid" to="primarycontactid" alias="pc"><attribute name="emailaddress1"/>'
    + '<filter><condition attribute="lastname" operator="null"/></filter></link-entity></entity></fetch>';

  it('shows the main table for fetch', () => {
    expect(targetOf(QUERY, 'fetch')).toEqual(table('account'));
  });

  it('shows the table for entity and all-attributes', () => {
    expect(targetOf(QUERY, 'entity')).toEqual(table('account'));
    expect(targetOf(QUERY, 'all-attributes')).toEqual(table('account'));
  });

  it('shows the linked table for a link-entity', () => {
    expect(targetOf(QUERY, 'link-entity')).toEqual(table('contact'));
  });

  // The tree keeps a link-entity before a filter, so the nodes of the link come first
  it('shows the table that a filter filters', () => {
    expect(targetOf(QUERY, 'filter', 0)).toEqual(table('contact'));
    expect(targetOf(QUERY, 'filter', 1)).toEqual(table('account'));
  });

  it('shows the column of an attribute, a condition, a value and an order', () => {
    expect(targetOf(QUERY, 'attribute', 0)).toEqual(column('account', 'name'));
    expect(targetOf(QUERY, 'attribute', 1)).toEqual(column('contact', 'emailaddress1'));
    expect(targetOf(QUERY, 'condition', 0)).toEqual(column('contact', 'lastname'));
    expect(targetOf(QUERY, 'condition', 1)).toEqual(column('account', 'industrycode'));
    expect(targetOf(QUERY, 'value')).toEqual(column('account', 'industrycode'));
    expect(targetOf(QUERY, 'order')).toEqual(column('account', 'revenue'));
  });

  it('shows the column of the table that entityname points to', () => {
    expect(targetOf(QUERY, 'condition', 2)).toEqual(column('contact', 'fullname'));
    expect(targetOf('<fetch><entity name="account"><order entityname="pc" attribute="fullname"/>'
      + '<link-entity name="contact" from="contactid" to="primarycontactid" alias="pc"/></entity></fetch>', 'order'))
      .toEqual(column('contact', 'fullname'));
  });

  it('has no table when entityname points to nothing', () => {
    expect(targetOf('<fetch><entity name="account"><filter><condition entityname="x" attribute="name" operator="null"/>'
      + '</filter></entity></fetch>', 'condition')).toEqual(column(null, 'name'));
  });

  it('shows the column of the attribute that the alias of an order points to', () => {
    const xml = '<fetch aggregate="true"><entity name="account"><order alias="total"/>'
      + '<link-entity name="opportunity" from="customerid" to="accountid"><attribute name="estimatedvalue" alias="total" aggregate="sum"/>'
      + '</link-entity></entity></fetch>';

    expect(targetOf(xml, 'order')).toEqual(column('opportunity', 'estimatedvalue'));
  });

  it('has no column when no attribute has the alias of an order', () => {
    expect(targetOf('<fetch aggregate="true"><entity name="account"><order alias="total"/></entity></fetch>', 'order'))
      .toEqual(column('account', null));
  });

  it('has no table or column while the node names none', () => {
    expect(targetOf('<fetch><entity/></fetch>', 'entity')).toEqual(table(null));
    expect(targetOf('<fetch><entity name="account"><attribute/></entity></fetch>', 'attribute')).toEqual(column('account', null));
  });
});
