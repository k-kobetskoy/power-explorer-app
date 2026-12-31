import { buildColumnPlanFromText } from './column-plan-from-text';

describe('buildColumnPlanFromText', () => {
  const plan = (xml: string, primary: string | null = 'account') => buildColumnPlanFromText(xml, primary);

  it('plans the attributes of a plain query in the order of the text', () => {
    expect(plan('<fetch><entity name="account"><attribute name="name" /><attribute name="revenue" alias="r" /></entity></fetch>')).toEqual({
      aggregate: false,
      entities: [{
        entityName: 'account',
        alias: null,
        linkType: null,
        attributes: [
          { name: 'name', alias: null, aggregate: null, groupBy: false },
          { name: 'revenue', alias: 'r', aggregate: null, groupBy: false }
        ],
        allAttributes: false
      }]
    });
  });

  it('asks for every attribute when the entity names none or has all-attributes', () => {
    expect(plan('<fetch><entity name="account" /></fetch>').entities[0].allAttributes).toBe(true);
    expect(plan('<fetch><entity name="account"><attribute name="name" /><all-attributes /></entity></fetch>').entities[0].allAttributes).toBe(true);
  });

  it('plans a link-entity with its alias after the primary entity, nested links included', () => {
    const result = plan(`<fetch><entity name="account"><attribute name="name" />
      <link-entity name="contact" from="contactid" to="primarycontactid" alias="pc"><attribute name="fullname" />
        <link-entity name="systemuser" from="systemuserid" to="ownerid" /></link-entity>
    </entity></fetch>`);

    expect(result.entities.map(entity => [entity.entityName, entity.alias, entity.allAttributes])).toEqual([
      ['account', null, false], ['contact', 'pc', false], ['systemuser', null, true]
    ]);
  });

  it('leaves out a link of a subquery whose alias a link of the main query has, so that it takes no column', () => {
    const result = plan(`<fetch><entity name="account">
      <link-entity name="account" from="accountid" to="parentaccountid" alias="x" link-type="exists">
        <link-entity name="task" from="regardingobjectid" to="accountid" alias="c" /></link-entity>
      <link-entity name="contact" from="contactid" to="primarycontactid" alias="c" />
    </entity></fetch>`);

    expect(result.entities.map(entity => entity.entityName)).toEqual(['account', 'account', 'contact']);
  });

  it('reads the link type, lower case', () => {
    const result = plan(`<fetch><entity name="account"><attribute name="name" />
      <link-entity name="contact" from="contactid" to="primarycontactid" link-type=" MatchFirstRowUsingCrossApply "><attribute name="fullname" /></link-entity>
      <link-entity name="systemuser" from="systemuserid" to="ownerid" link-type="" />
    </entity></fetch>`);

    expect(result.entities.map(entity => entity.linkType)).toEqual([null, 'matchfirstrowusingcrossapply', null]);
  });

  it('leaves out a link that only filters the parent rows, wherever it sits (PER-70)', () => {
    const result = plan(`<fetch><entity name="account"><attribute name="name" />
      <link-entity name="contact" from="contactid" to="primarycontactid" link-type="any"><filter><condition attribute="fullname" operator="eq" value="x" /></filter></link-entity>
      <filter><link-entity name="systemuser" from="systemuserid" to="ownerid" link-type="not all"><filter /></link-entity></filter>
      <link-entity name="lead" from="a" to="b" link-type="outer"><attribute name="subject" /></link-entity>
      <link-entity name="lead" from="a" to="b"><link-entity name="task" from="a" to="b" link-type="any" /></link-entity>
    </entity></fetch>`);

    expect(result.entities.map(entity => entity.entityName)).toEqual(['account', 'lead', 'lead', 'task']);
  });

  it('keeps a link of a filter type under another link-entity: that is an error of the node, not a filter (PER-70)', () => {
    const result = plan(`<fetch><entity name="account"><attribute name="name" />
      <link-entity name="contact" from="a" to="b" link-type="outer"><link-entity name="task" from="a" to="b" link-type="any" /></link-entity>
    </entity></fetch>`);

    expect(result.entities.map(entity => entity.entityName)).toEqual(['account', 'contact', 'task']);
  });

  it('reads aggregate and group by, and shows no all-attributes for an aggregate query', () => {
    const result = plan(`<fetch aggregate="true"><entity name="account">
      <attribute name="statecode" alias="state" groupby="true" /><attribute name="revenue" alias="total" aggregate="sum" /></entity></fetch>`);

    expect(result.aggregate).toBe(true);
    expect(result.entities[0].allAttributes).toBe(false);
    expect(result.entities[0].attributes).toEqual([
      { name: 'statecode', alias: 'state', aggregate: null, groupBy: true },
      { name: 'revenue', alias: 'total', aggregate: 'sum', groupBy: false }
    ]);
  });

  it('skips elements it does not know and keeps the rest', () => {
    const result = plan('<fetch><entity name="account"><attribute name="name" /><mystery name="x"><attribute name="hidden" /></mystery></entity></fetch>');

    expect(result.entities.length).toBe(1);
    expect(result.entities[0].attributes.map(attribute => attribute.name)).toEqual(['name']);
  });

  it('shows what Dataverse returns for the primary entity when the text is not well-formed', () => {
    expect(plan('<fetch><entity name="account"><attribute name="name"></fetch>')).toEqual({
      aggregate: false,
      entities: [{ entityName: 'account', alias: null, linkType: null, attributes: [], allAttributes: true }]
    });
  });

  it('has no entities when the primary entity has no name', () => {
    expect(plan('<fetch><entity /></fetch>', null).entities).toEqual([]);
    expect(plan('<fetch><entity name="" /></fetch>', null).entities).toEqual([]);
    expect(plan('<fetch', null).entities).toEqual([]);
  });
});
