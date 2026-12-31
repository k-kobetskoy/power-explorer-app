import { entityNamesOf } from './entity-names';
import { ModelNode } from './model-node';
import { parse } from './parse';
import { indexOf } from './tree-index';

describe('entityNamesOf, the entity an entityname names (PER-142)', () => {
  const link = (attributes: string, body = '') => `<link-entity ${attributes} from="parentcustomerid" to="accountid">${body}</link-entity>`;
  const query = (body: string) =>
    `<fetch><entity name="account"><attribute name="name" />${body}<filter><condition attribute="name" operator="eq" value="x" /></filter></entity></fetch>`;

  /** Looks a name up from the last condition of the query. */
  function read(text: string) {
    let next = 0;
    const result = parse(text, { newId: () => String(next++) });
    if ('errors' in result) {
      throw new Error(result.errors[0].message);
    }

    const index = indexOf(result.tree);
    const nodes: ModelNode[] = [];
    const walk = (node: ModelNode) => {
      nodes.push(node);
      node.children.forEach(walk);
    };
    walk(result.tree);
    const condition = nodes.filter(node => node.tag === 'condition').at(-1)!;

    return {
      find: (name: string) => entityNamesOf(index).find(condition, name),
      links: nodes.filter(node => node.tag === 'link-entity'),
      main: index.main
    };
  }

  it('finds the link-entity by its alias', () => {
    const { find, links } = read(query(link('name="contact" alias="c"')));
    expect(find('c')).toBe(links[0]);
  });

  it('finds a link-entity without an alias by its name', () => {
    const { find, links } = read(query(link('name="contact"')));
    expect(find('contact')).toBe(links[0]);
  });

  it('finds the main entity by its name', () => {
    const { find, main } = read(query(link('name="contact" alias="c"')));
    expect(find('account')).toBe(main);
  });

  it('finds a link-entity that has an alias by its name, after the alias lookup', () => {
    const { find, links } = read(query(link('name="contact" alias="c"')));
    expect(find('contact')).toBe(links[0]);
  });

  it('prefers an alias to the name of another link-entity', () => {
    const { find, links } = read(query(link('name="contact" alias="x"') + link('name="lead" alias="contact"')));
    expect(find('contact')).toBe(links[1]);
  });

  it('takes the first of two link-entities that share a name', () => {
    const { find, links } = read(query(link('name="contact"') + link('name="contact"')));
    expect(find('contact')).toBe(links[0]);
  });

  it('does not find an unknown name', () => {
    const { find } = read(query(link('name="contact" alias="c"')));
    expect(find('zz')).toBeNull();
  });

  it('does not ignore the case: Dataverse reports "U" as not found when the alias is "u"', () => {
    const { find } = read(query(link('name="contact" alias="c"')));
    expect(find('C')).toBeNull();
    expect(find('Account')).toBeNull();
    expect(find('Contact')).toBeNull();
  });

  for (const type of ['any', 'not any', 'all', 'not all']) {
    it(`does not find a link of type "${type}" that only filters the parent rows`, () => {
      const { find } = read(query(link(`name="contact" alias="c" link-type="${type}"`)));
      expect(find('c')).toBeNull();
      expect(find('contact')).toBeNull();
    });
  }

  it('does not find a link inside a filter', () => {
    const { find } = read(query(`<filter>${link('name="contact" alias="c" link-type="any"')}</filter>`));
    expect(find('c')).toBeNull();
  });

  for (const type of ['inner', 'outer', 'exists', 'in', 'matchfirstrowusingcrossapply', 'natural']) {
    it(`finds a link of type "${type}"`, () => {
      const { find, links } = read(query(link(`name="contact" alias="c" link-type="${type}"`)));
      expect(find('c')).toBe(links[0]);
    });
  }

  it('finds a link-entity nested in another one', () => {
    const { find, links } = read(query(link('name="contact" alias="c"', link('name="lead" alias="l"'))));
    expect(find('l')).toBe(links[1]);
  });
});
