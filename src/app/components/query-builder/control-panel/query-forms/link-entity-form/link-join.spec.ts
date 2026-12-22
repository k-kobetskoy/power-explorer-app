import { LinkEntityResponseModel, ManyToManyModel, RelationshipType } from 'src/app/models/incoming/link/link-entity-response-model';
import {
  JoinCardInput, RelationOption, describeJoin, distributeLimit, findMatch, nodeJoin, offeredRelation, rankRelations, relationOptions, relationshipsUnavailable, secondHalves, sortRelations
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
      expect(option.junction!.to).toBe('systemuserid');
    });

    it('gives two options for a relationship of an entity with itself, one for each direction', () => {
      const { manyToMany } = relationOptions(model('account', partners), keyOf);

      expect(manyToMany.length).toBe(2);
      expect(manyToMany.map(option => option.entity)).toEqual(['account', 'account']);
      expect(manyToMany.map(option => option.junction!.from)).toEqual(['accountidone', 'accountidtwo']);
      expect(manyToMany.map(option => option.to)).toEqual(['accountidtwo', 'accountidone']);
      expect(manyToMany.every(option => option.junction!.to === 'accountid' && option.from === 'accountid')).toBe(true);
    });

    it('offers nothing while a primary key is unknown, and nothing for a response without N:N', () => {
      expect(relationOptions(model('account', accountLead), () => undefined).manyToMany).toEqual([]);
      expect(relationOptions(model('account', accountLead), entity => entity === 'account' ? 'accountid' : undefined).manyToMany).toEqual([]);
      expect(relationOptions({ LogicalName: 'account', OneToManyRelationships: [], ManyToOneRelationships: [] }, keyOf).manyToMany).toEqual([]);
      expect(relationOptions(undefined!, keyOf).manyToMany).toEqual([]);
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
      expect(card.join!.left).toEqual({ entity: 'accountleads', column: 'accountid' });
    });

    it('offers to add the missing link to the target, calm and not as a warning', () => {
      const card = describeJoin({ ...base, targetLinkPresent: false });

      expect(card.text).toBe('accountleads_association · N:N · no link to lead under this table');
      expect(card.tone).toBe('muted');
      expect(card.add!.option).toBe(option);
      expect(card.add!.ariaLabel).toBe('Add link to lead under accountleads');
      expect(card.add!.tooltip).toBe('Adds lead.leadid = accountleads.leadid');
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
      expect(outer.restore!.option).toBe(option);
      expect(outer.restore!.tooltip).toBe('Back to accountleads.accountid = account.accountid');
      expect(inner.restore!.option).toBe(half);
      expect(inner.restore!.tooltip).toBe('Back to lead.leadid = accountleads.leadid');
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

describe('link-join, the reasons the relationships are missing (PER-153)', () => {
  const base: JoinCardInput = {
    mode: 'relationships', parentName: 'account', parentIsValid: true, loading: false,
    name: '', from: '', to: '', options: [], note: null
  };
  const text = (input: Partial<JoinCardInput>) => describeJoin({ ...base, ...input }).text;

  it('says there is no environment', () => {
    expect(text({ hasEnvironment: false })).toBe('Connect to an environment to load the relationships.');
    expect(text({ hasEnvironment: false, name: 'contact' })).toBe('Connect to an environment to load the relationships.');
  });

  it('says that the relationships did not load, and how to try again', () => {
    expect(text({ relationshipsFailed: true, name: 'contact' }))
      .toBe('Could not load the relationships of account. Use Reload metadata at the top of the panel to try again.');
  });

  it('says that the parent could not be checked, in each mode', () => {
    expect(text({ parentIsValid: false, parentCouldNotCheck: true })).toBe(
      'The parent entity could not be checked, so there are no relationships to offer. Use Reload metadata at the top of the panel to try again, or switch to All entities.');
    expect(text({ mode: 'all', parentIsValid: false, parentCouldNotCheck: true })).toBe(
      'The parent entity could not be checked, so To has no columns to offer. Use Reload metadata at the top of the panel to try again.');
  });

  it('keeps the text of a parent that is not valid', () => {
    expect(text({ parentIsValid: false })).toBe('The parent has no valid entity yet, so there are no relationships. Set the parent first, or switch to All entities.');
  });

  it('checks the reasons in order: environment, parent not checked, parent not valid, loading, failed load, the rest', () => {
    const all = { hasEnvironment: false, parentCouldNotCheck: true, parentIsValid: false, loading: true, relationshipsFailed: true };

    expect(text(all)).toContain('Connect to an environment');
    expect(text({ ...all, hasEnvironment: true })).toContain('could not be checked');
    expect(text({ ...all, hasEnvironment: true, parentCouldNotCheck: false })).toContain('has no valid entity');
    expect(text({ ...all, hasEnvironment: true, parentCouldNotCheck: false, parentIsValid: true })).toBe('Loading relationships of account…');
    expect(text({ ...all, hasEnvironment: true, parentCouldNotCheck: false, parentIsValid: true, loading: false })).toContain('Could not load the relationships');
  });

  it('puts the notes of the last change before every reason', () => {
    expect(text({ hasEnvironment: false, note: 'cleared', name: '' })).toContain('Entity cleared');
    expect(text({ relationshipsFailed: true, note: 'changed', name: 'contact' })).toContain('Entity changed');
  });

  it('keeps Pick an entity in All entities without an entity, when there is no environment or the load failed', () => {
    expect(text({ mode: 'all', hasEnvironment: false })).toBe('Pick an entity, then set From and To yourself.');
    expect(text({ mode: 'all', relationshipsFailed: true })).toBe('Pick an entity, then set From and To yourself.');
    expect(text({ mode: 'all', hasEnvironment: false, name: 'contact' })).toBe('Connect to an environment to load the relationships.');
  });

  it('says No relationship between only when the relationships loaded and there is none', () => {
    expect(text({ name: 'contact' })).toBe('No relationship between contact and account. Set From and To yourself.');
  });

  it('gives the same reason to the card and to the list', () => {
    const state = { hasEnvironment: true, parentCouldNotCheck: false, parentIsValid: true, loading: false, failed: false };

    expect(relationshipsUnavailable({ ...state, hasEnvironment: false, loading: true })).toBe('no-environment');
    expect(relationshipsUnavailable({ ...state, parentCouldNotCheck: true, parentIsValid: false })).toBe('parent-not-checked');
    expect(relationshipsUnavailable({ ...state, parentIsValid: false })).toBe('parent-invalid');
    expect(relationshipsUnavailable({ ...state, loading: true, failed: true })).toBe('loading');
    expect(relationshipsUnavailable({ ...state, failed: true })).toBe('load-failed');
    expect(relationshipsUnavailable(state)).toBe('none');
  });
});

describe('link-join, the order of the list (PER-152)', () => {
  const option = (entity: string, schema: string, from = 'a', to = 'b', junction?: RelationOption['junction']): RelationOption => ({
    relation: { SchemaName: schema } as RelationOption['relation'], kind: '1:N', entity, from, to, junction
  });
  const schemas = (options: RelationOption[]) => options.map(item => item.relation.SchemaName);

  describe('sortRelations', () => {
    it('sorts by the entity, then by the name of the relationship, and leaves the given list as it is', () => {
      const given = [option('contact', 'c_b'), option('account', 'z'), option('contact', 'c_a')];

      expect(schemas(sortRelations(given))).toEqual(['z', 'c_a', 'c_b']);
      expect(schemas(given)).toEqual(['c_b', 'z', 'c_a']);
    });
  });

  describe('rankRelations', () => {
    it('puts the entity that is the text first, then one that starts with it, then one that contains it', () => {
      const sorted = sortRelations([option('xaccount', 'r1'), option('accountnote', 'r2'), option('account', 'r3'), option('lead', 'r4')]);

      expect(schemas(rankRelations(sorted, 'account'))).toEqual(['r3', 'r2', 'r1']);
    });

    it('puts a match only by the relationship, From, To or the intersect table last, after every match by the entity', () => {
      const sorted = sortRelations([
        option('lead', 'account_lead'),
        option('lead2', 'r2', 'accountid', 'x'),
        option('lead3', 'r3', 'x', 'accountid'),
        option('lead4', 'r4', 'x', 'y', { entity: 'accountleads', from: 'k', to: 'k' }),
        option('lead5', 'r5', 'x', 'y', { entity: 'z', from: 'accountid', to: 'k' }),
        option('lead6', 'r6'),
        option('zaccount', 'r7')
      ]);

      expect(schemas(rankRelations(sorted, 'account'))).toEqual(['r7', 'account_lead', 'r2', 'r3', 'r4', 'r5']);
    });

    it('keeps the order of the relationships of one entity', () => {
      const sorted = sortRelations([option('contact', 'b'), option('contact', 'a')]);

      expect(schemas(rankRelations(sorted, 'contact'))).toEqual(['a', 'b']);
    });

    it('ignores the case, and gives everything for an empty text', () => {
      const sorted = sortRelations([option('Contact', 'r1'), option('lead', 'r2')]);

      expect(schemas(rankRelations(sorted, 'contact'))).toEqual(['r1']);
      expect(schemas(rankRelations(sorted, ''))).toEqual(['r1', 'r2']);
    });
  });
});
