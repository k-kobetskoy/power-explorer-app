import { BuilderState, Command } from './command';
import { removeAttribute, setAttribute } from './field-commands';
import { addTargetLink, changePair, isEmptyLink, pickManyToMany, pickRelation, setLinkEntity } from './link-commands';
import { LinkAliasMode } from './link-alias';
import { createNode } from './model-node';
import { render } from './render';
import { addNode, setDisabled } from './structure-commands';
import { indexOf } from './tree-index';

describe('the alias of a new link (PER-356)', () => {
  let state: BuilderState;
  let ids: number;

  beforeEach(() => {
    ids = 0;
    const entity = createNode('entity', 'entity', { attributes: [{ name: 'name', value: 'account' }] });
    state = { tree: createNode('fetch', 'fetch', { children: [entity] }), selectedId: 'entity', collapsedIds: new Set(), epoch: 0 };
  });

  function run(command: Command): string {
    const result = command(state, () => `node${++ids}`);
    state = result.state;
    return result.added?.[0] ?? '';
  }

  const addLink = (parentId = 'entity'): string => run(addNode(parentId, 'link-entity'));
  const link = (id: string) => indexOf(state.tree).byId.get(id)!;
  const aliasOf = (id: string) => link(id).attributes.find(attribute => attribute.name === 'alias')?.value;
  const xml = () => render(state.tree).text;

  function linkTo(table: string, aliasMode: LinkAliasMode = 'table', parentId = 'entity'): string {
    const id = addLink(parentId);
    run(setLinkEntity(id, table, { aliasMode }));
    return id;
  }

  it('gives no alias with the setting "None"', () => {
    expect(aliasOf(linkTo('contact', 'none'))).toBeUndefined();
  });

  it('writes the alias together with the table', () => {
    expect(aliasOf(linkTo('contact'))).toBe('contact');
    expect(aliasOf(linkTo('new_project_task', 'short'))).toBe('pt');
  });

  it('writes it together with a relationship', () => {
    const id = addLink();

    run(pickRelation(id, { entity: 'contact', from: 'contactid', to: 'primarycontactid' }, { aliasMode: 'short' }));

    expect(aliasOf(id)).toBe('con');
  });

  it('numbers the second link to the same table', () => {
    linkTo('contact');

    expect(aliasOf(linkTo('contact'))).toBe('contact2');
    expect(aliasOf(linkTo('contact'))).toBe('contact3');
  });

  it('takes the name of the main entity as taken', () => {
    expect(aliasOf(linkTo('account'))).toBe('account2');
  });

  it('compares taken names in any case, the aliases of turned-off links too', () => {
    const typed = linkTo('lead', 'none');
    run(setAttribute(typed, 'alias', 'Contact'));
    run(setDisabled(typed, true));

    expect(aliasOf(linkTo('contact'))).toBe('contact2');
  });

  it('takes the name Dataverse gives a link without an alias', () => {
    linkTo('contact', 'none');
    linkTo('lead', 'none');

    expect(aliasOf(linkTo('contact1'))).toBe('contact12');
    expect(aliasOf(linkTo('lead2'))).toBe('lead22');
  });

  it('follows the table while the alias is the generated one', () => {
    const id = linkTo('contact');

    run(setLinkEntity(id, 'lead', { aliasMode: 'table' }));

    expect(aliasOf(id)).toBe('lead');
  });

  it('keeps an alias the user typed', () => {
    const id = linkTo('contact');
    run(setAttribute(id, 'alias', 'boss'));

    run(setLinkEntity(id, 'lead', { aliasMode: 'table' }));

    expect(aliasOf(id)).toBe('boss');
  });

  it('does not bring an erased alias back', () => {
    const id = linkTo('contact');
    run(removeAttribute(id, 'alias'));

    run(setLinkEntity(id, 'lead', { aliasMode: 'table' }));

    expect(aliasOf(id)).toBeUndefined();
  });

  it('removes the generated alias with the table, and on a change of the table with the setting "None"', () => {
    const cleared = linkTo('contact');
    run(setLinkEntity(cleared, '', { aliasMode: 'table' }));
    expect(aliasOf(cleared)).toBeUndefined();

    const changed = linkTo('contact');
    run(setLinkEntity(changed, 'lead', { aliasMode: 'none' }));
    expect(aliasOf(changed)).toBeUndefined();
  });

  it('leaves the alias when only the case of the table changes', () => {
    const id = linkTo('contact');

    run(setLinkEntity(id, 'Contact', { aliasMode: 'table' }));

    expect(aliasOf(id)).toBe('contact');
  });

  it('gives none to a link that only filters', () => {
    const filter = run(addNode('entity', 'filter'));
    const inFilter = linkTo('contact', 'table', filter);
    const exists = addLink();
    run(setAttribute(exists, 'link-type', 'exists'));
    run(setLinkEntity(exists, 'lead', { aliasMode: 'table' }));

    expect(aliasOf(inFilter)).toBeUndefined();
    expect(aliasOf(linkTo('task', 'table', inFilter))).toBeUndefined();
    expect(aliasOf(exists)).toBeUndefined();
  });

  it('gives none to a link read from text', () => {
    const parsed = createNode('parsed', 'link-entity', { attributes: [{ name: 'name', value: 'lead' }] });
    const entity = createNode('entity', 'entity', { attributes: [{ name: 'name', value: 'account' }], children: [parsed] });
    state = { ...state, tree: createNode('fetch', 'fetch', { children: [entity] }) };

    run(setLinkEntity('parsed', 'task', { aliasMode: 'table' }));

    expect(aliasOf('parsed')).toBeUndefined();
  });

  describe('many-to-many', () => {
    const pair = {
      intersect: { entity: 'accountleads', from: 'accountid', to: 'accountid' },
      target: { entity: 'lead', from: 'leadid', to: 'leadid' }
    };
    const otherPair = {
      intersect: { entity: 'accountcontacts', from: 'accountid', to: 'accountid' },
      target: { entity: 'contact', from: 'contactid', to: 'contactid' }
    };

    it('names the target and not the intersect link', () => {
      const id = addLink();

      run(pickManyToMany(id, pair, 'table'));

      expect(xml().replace(/\s+/g, ' ')).toContain('<link-entity name="accountleads" from="accountid" to="accountid" intersect="true">'
        + ' <link-entity name="lead" from="leadid" to="leadid" alias="lead" />');
    });

    it('takes the generated alias away when the link becomes the intersect link', () => {
      const id = addLink();
      run(pickManyToMany(id, pair, 'table'));
      const intersect = indexOf(state.tree).parentOf.get(id)!.id;

      run(changePair(intersect, otherPair, pair.target, 'table'));

      expect(aliasOf(intersect)).toBeUndefined();
      expect(aliasOf(id)).toBe('contact');
    });

    it('names a link to the target that is added later', () => {
      const intersect = linkTo('accountleads', 'none');
      run(setAttribute(intersect, 'intersect', 'true'));

      const target = run(addTargetLink(intersect, pair.target, 'short'));

      expect(aliasOf(target)).toBe('lea');
    });

    it('counts a link with only a generated alias as empty', () => {
      const id = linkTo('contact');
      expect(isEmptyLink(link(id))).toBe(true);

      run(setAttribute(id, 'alias', 'boss'));
      expect(isEmptyLink(link(id))).toBe(false);
    });
  });
});
