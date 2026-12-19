import { LinkEntityResponseModel, ManyToManyModel, RelationshipType } from 'src/app/models/incoming/link/link-entity-response-model';
import {
  JoinCardInput, RelationOption, describeJoin, distributeLimit, findMatch, nodeJoin, offeredRelation, relationOptions, secondHalves
} from './link-join';

describe('link-join, N:N (PER-88)', () => {
  const primaryKeys: { [entity: string]: string } = {
    account: 'accountid', lead: 'leadid', systemuser: 'systemuserid', team: 'teamid', contact: 'contactid'
  };
  const keyOf = (entity: string) => primaryKeys[entity];

  const accountLead: ManyToManyModel = {
    SchemaName: 'accountleads_association', IntersectEntityName: 'accountleads',
    Entity1LogicalName: 'account', Entity1IntersectAttribute: 'accountid',
    Entity2LogicalName: 'lead', Entity2IntersectAttribute: 'leadid'
  };
  const teamMembership: ManyToManyModel = {
    SchemaName: 'teammembership_association', IntersectEntityName: 'teammembership',
    Entity1LogicalName: 'systemuser', Entity1IntersectAttribute: 'systemuserid',
    Entity2LogicalName: 'team', Entity2IntersectAttribute: 'teamid'
  };
  const partners: ManyToManyModel = {
    SchemaName: 'pet_accountpartner', IntersectEntityName: 'pet_accountpartner',
    Entity1LogicalName: 'account', Entity1IntersectAttribute: 'accountidone',
    Entity2LogicalName: 'account', Entity2IntersectAttribute: 'accountidtwo'
  };

  const model = (logicalName: string, ...relations: ManyToManyModel[]): LinkEntityResponseModel => ({
    LogicalName: logicalName, OneToManyRelationships: [], ManyToOneRelationships: [], ManyToManyRelationships: relations
  });

  describe('options', () => {
    it('reads the target, the columns of the target link and the columns of the intersect link', () => {
      const [option] = relationOptions(model('account', accountLead), keyOf).manyToMany;

      expect(option.kind).toBe('N:N');
      expect(option.relation.SchemaName).toBe('accountleads_association');
      expect(option.entity).toBe('lead');
      expect(option.from).toBe('leadid');
      expect(option.to).toBe('leadid');
      expect(option.junction).toEqual({ entity: 'accountleads', from: 'accountid', to: 'accountid' });
    });

    it('is the same relationship seen from the other entity, with the sides swapped', () => {
      const [option] = relationOptions(model('lead', accountLead), keyOf).manyToMany;

      expect(option.entity).toBe('account');
      expect(option.junction).toEqual({ entity: 'accountleads', from: 'leadid', to: 'leadid' });
    });

    it('takes the key columns from the metadata and does not guess them from the names', () => {
      const custom = (entity: string) => ({ systemuser: 'systemuserid', team: 'teamid' } as { [e: string]: string })[entity];
      const [option] = relationOptions(model('systemuser', teamMembership), custom).manyToMany;

      expect(option.entity).toBe('team');
      expect(option.from).toBe('teamid');
      expect(option.junction.to).toBe('systemuserid');
    });

    it('gives two options for a relationship of an entity with itself, one for each direction', () => {
      const { manyToMany } = relationOptions(model('account', partners), keyOf);

      expect(manyToMany.length).toBe(2);
      expect(manyToMany.map(option => option.entity)).toEqual(['account', 'account']);
      expect(manyToMany.map(option => option.junction.from)).toEqual(['accountidone', 'accountidtwo']);
      expect(manyToMany.map(option => option.to)).toEqual(['accountidtwo', 'accountidone']);
      expect(manyToMany.every(option => option.junction.to === 'accountid' && option.from === 'accountid')).toBeTrue();
    });

    it('offers nothing while a primary key is unknown, and nothing for a response without N:N', () => {
      expect(relationOptions(model('account', accountLead), () => undefined).manyToMany).toEqual([]);
      expect(relationOptions(model('account', accountLead), entity => entity === 'account' ? 'accountid' : undefined).manyToMany).toEqual([]);
      expect(relationOptions({ LogicalName: 'account', OneToManyRelationships: [], ManyToOneRelationships: [] }, keyOf).manyToMany).toEqual([]);
      expect(relationOptions(undefined, keyOf).manyToMany).toEqual([]);
    });

    it('leaves out a relationship the entity is not a side of', () => {
      expect(relationOptions(model('contact', accountLead), keyOf).manyToMany).toEqual([]);
    });
  });

  describe('matching', () => {
    const [option] = relationOptions(model('account', accountLead), keyOf).manyToMany;

    it('knows the intersect link by its own join, not by the entity of the target', () => {
      expect(findMatch([option], 'accountleads', 'accountid', 'accountid')).toBe(option);
      expect(findMatch([option], 'ACCOUNTLEADS', 'AccountId', 'accountid')).toBe(option);
      expect(findMatch([option], 'lead', 'leadid', 'leadid')).toBeNull();
      expect(nodeJoin(option)).toEqual(option.junction);
    });

    it('knows the link under the intersect link as the second half', () => {
      const halves = secondHalves([option], { entity: 'accountleads', from: 'accountid', to: 'accountid' });

      expect(halves.length).toBe(1);
      expect(halves[0].kind).toBe('N:N half');
      expect(findMatch(halves, 'lead', 'leadid', 'leadid')).toBe(halves[0]);
      expect(findMatch(halves, 'accountleads', 'accountid', 'accountid')).toBeNull();
    });

    it('offers no second half for an intersect link that is not the one of the relationship', () => {
      expect(secondHalves([option], { entity: 'accountleads', from: 'leadid', to: 'accountid' })).toEqual([]);
      expect(secondHalves([option], { entity: 'teammembership', from: 'accountid', to: 'accountid' })).toEqual([]);
    });

    it('gives only the half of the direction the intersect link has, for an entity with itself', () => {
      const { manyToMany } = relationOptions(model('account', partners), keyOf);
      const halves = secondHalves(manyToMany, { entity: 'pet_accountpartner', from: 'accountidtwo', to: 'accountid' });

      expect(halves.length).toBe(1);
      expect(halves[0].from).toBe('accountid');
      expect(halves[0].to).toBe('accountidone');
    });

    it('remembers the pair by the entity of the link it belongs to', () => {
      expect(offeredRelation([option], option, 'accountleads')).toBe(option);
      expect(offeredRelation([option], option, 'lead')).toBeNull();
    });
  });

  describe('the card', () => {
    const [option] = relationOptions(model('account', accountLead), keyOf).manyToMany;
    const [half] = secondHalves([option], { entity: 'accountleads', from: 'accountid', to: 'accountid' });
    const base: JoinCardInput = {
      mode: 'relationships', parentName: 'account', parentIsValid: true, loading: false,
      name: 'accountleads', from: 'accountid', to: 'accountid', options: [option], note: null
    };

    it('says that the intersect link is the table between its parent and the target', () => {
      const card = describeJoin({ ...base, targetLinkPresent: true });

      expect(card.text).toBe('accountleads_association · N:N · intersect table of account and lead');
      expect(card.add).toBeNull();
      expect(card.join.left).toEqual({ entity: 'accountleads', column: 'accountid' });
    });

    it('offers to add the missing link to the target, calm and not as a warning', () => {
      const card = describeJoin({ ...base, targetLinkPresent: false });

      expect(card.text).toBe('accountleads_association · N:N · no link to lead under this table');
      expect(card.tone).toBe('muted');
      expect(card.add.option).toBe(option);
      expect(card.add.ariaLabel).toBe('Add the link to lead under accountleads');
      expect(card.add.tooltip).toBe('Adds lead.leadid = accountleads.leadid');
    });

    it('says which intersect table the link under it goes through, and that both links were filled', () => {
      const input = { ...base, parentName: 'accountleads', name: 'lead', from: 'leadid', to: 'leadid', options: [half] };

      expect(describeJoin(input).text).toBe('accountleads_association · N:N via accountleads');
      expect(describeJoin({ ...input, note: 'filled' }).text).toBe('accountleads_association · N:N via accountleads · filled both links');
      expect(describeJoin(input).add).toBeNull();
    });

    it('offers Restore for a pair the user edited away from, on either link, with the join of that link', () => {
      const outer = describeJoin({ ...base, from: 'leadid', remembered: option });
      const inner = describeJoin({ ...base, parentName: 'accountleads', name: 'lead', from: 'x', to: 'leadid', options: [half], remembered: half });

      expect(outer.tone).toBe('warning');
      expect(outer.restore.option).toBe(option);
      expect(outer.restore.tooltip).toBe('Back to accountleads.accountid = account.accountid');
      expect(inner.restore.option).toBe(half);
      expect(inner.restore.tooltip).toBe('Back to lead.leadid = accountleads.leadid');
    });

    it('adds what leaving the pair did to the note', () => {
      const removed = { target: 'lead', removedEmptyLink: true, keptLink: false };
      const kept = { target: 'lead', removedEmptyLink: false, keptLink: true };

      expect(describeJoin({ ...base, name: 'contact', from: '', to: '', note: 'changed', dissolved: removed }).text)
        .toBe('Entity changed, so From, To and Intersect were cleared. The empty link to lead was removed.');
      expect(describeJoin({ ...base, name: '', from: '', to: '', note: 'cleared', dissolved: kept }).text)
        .toBe('Entity cleared, so From, To and Intersect were cleared too. Alias, link type and the nodes under this link are kept. The link to lead under it is kept.');
      expect(describeJoin({ ...base, name: '', from: '', to: '', note: 'cleared' }).text)
        .toBe('Entity cleared, so From and To were cleared too. Alias, link type and the nodes under this link are kept.');
    });
  });

  describe('the limit of the list', () => {
    it('shares it equally and gives what a group leaves unused to the others', () => {
      expect(distributeLimit([100, 3, 0, 10], 50)).toEqual([37, 3, 0, 10]);
      expect(distributeLimit([0, 47, 3, 0], 50)).toEqual([0, 47, 3, 0]);
      expect(distributeLimit([0, 100, 3, 0], 50)).toEqual([0, 47, 3, 0]);
      expect(distributeLimit([30, 30, 30, 30], 50).reduce((a, b) => a + b, 0)).toBe(50);
      expect(distributeLimit([30, 30, 30, 30], 50)).toEqual([13, 13, 12, 12]);
      expect(distributeLimit([2, 1], 50)).toEqual([2, 1]);
      expect(distributeLimit([], 50)).toEqual([]);
    });
  });

  it('does not change what the options of 1:N and N:1 are', () => {
    const options: RelationOption[] = relationOptions({
      LogicalName: 'account',
      OneToManyRelationships: [{
        SchemaName: 'contact_customer_accounts', ReferencingEntityName: 'contact', ReferencingAttribute: 'parentcustomerid',
        ReferencedEntityName: 'account', ReferencedAttribute: 'accountid', RelationshipType: RelationshipType.OneToMany,
        ReferencingEntityNavigationPropertyName: '', ReferencedEntityNavigationPropertyName: ''
      }],
      ManyToOneRelationships: []
    }, keyOf).oneToMany;

    expect(options[0].kind).toBe('1:N');
    expect(nodeJoin(options[0])).toEqual({ entity: 'contact', from: 'parentcustomerid', to: 'accountid' });
  });
});
