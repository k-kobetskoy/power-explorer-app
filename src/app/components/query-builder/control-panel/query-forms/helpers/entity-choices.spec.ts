import { TestBed, fakeAsync, flush, tick } from '@angular/core/testing';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { xml } from '@codemirror/lang-xml';
import { provideQueryBuilderTesting } from '../../../services/query-builder-test-providers';
import { XmlParseService } from '../../../services/xml-parsing-services/xml-parse.service';
import { indexOf } from '../../../core/tree-index';
import { QueryStore } from '../../../store/query-store';
import { EntityChoice, entityChoices, entityFieldText, linkReference } from './entity-choices';
import { entityHint } from './entity-hint';
import { TestNode, TestQuery, testQuery } from '../../../services/query-testing';

// PER-142: what the Entity field offers and what the hints say, for each state of the query
describe('Entity of a condition or an order', () => {
  let nodeTree: TestQuery;
  let parseService: XmlParseService;
  let view: EditorView;

  const link = (attributes: string, body = '') => `<link-entity ${attributes} from="parentcustomerid" to="accountid">${body}</link-entity>`;
  const condition = '<condition attribute="name" operator="eq" value="x" />';
  const order = '<order attribute="name" />';
  const query = (body: string, main = 'account') =>
    `<fetch><entity${main ? ` name="${main}"` : ''}><attribute name="name" />${body}<filter>${condition}</filter>${order}</entity></fetch>`;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: provideQueryBuilderTesting() });
    nodeTree = testQuery();
    parseService = TestBed.inject(XmlParseService);
  });

  afterEach(() => view?.destroy());

  function parse(text: string): void {
    view = new EditorView({ state: EditorState.create({ doc: text, extensions: [xml()] }) });
    expect(parseService.parseXmlManually(view).success).toBe(true);
    tick(50);
  }

  const nodes = (tag: string): TestNode[] => {
    const result: TestNode[] = [];
    for (let node = nodeTree.root.next; node; node = node.next) {
      if (node.tagName === tag) result.push(node);
    }
    return result;
  };
  const tree = () => TestBed.inject(QueryStore).state.tree;
  const hintOf = (node: TestNode) => entityHint(tree(), node.id);
  const inState = (node: TestNode) => indexOf(tree()).byId.get(node.id)!;
  const choicesFor = (node: TestNode) => entityChoices(indexOf(tree()), inState(node));
  const fieldText = (value: string, choices: ReturnType<typeof choicesFor>, node: TestNode) =>
    entityFieldText(value, choices, indexOf(tree()), inState(node));
  const referenceOf = (link: TestNode, owner: TestNode) => {
    const index = indexOf(tree());
    return linkReference(index, index.byId.get(owner.id)!, index.byId.get(link.id)!);
  };
  const firstCondition = () => nodes('condition')[0];
  const firstOrder = () => nodes('order')[0];
  const shown = (choice: EntityChoice) => `${choice.label} / ${choice.description}${choice.disabled ? ' (off)' : ''}`;
  const links = (node: TestNode) => choicesFor(node).links.map(shown);

  describe('a link to the table of the main entity (PER-413)', () => {
    it('gives its entry a value of its own, so the name of the main entity does not select it', fakeAsync(() => {
      parse(query(link('name="account"')));

      for (const holder of [firstCondition(), firstOrder()]) {
        expect(links(holder)).toEqual(['account / Same name as the main entity (off)']);
        expect(choicesFor(holder).links[0].value).not.toBe('account');
        expect(fieldText('account', choicesFor(holder), holder)).toBe('account');
      }
      flush();
    }));
  });

  describe('an alias that is the name of the main entity (PER-428)', () => {
    const aliased = link('name="contact" alias="account"');

    it('is off for a condition, is not the selected entry and says to change the alias', fakeAsync(() => {
      parse(query(aliased));
      const holder = firstCondition();
      const choices = choicesFor(holder);

      expect(links(holder)).toEqual(['account / Same name as the main entity (off)']);
      expect(choices.links[0].value).not.toBe('account');
      expect(choices.notes).toEqual(['account is also the name of the main entity. Set another alias on the link to choose it here.']);
      expect(fieldText('account', choices, holder)).toBe('account');
      expect(referenceOf(nodes('link-entity')[0], holder)).toBeNull();
      flush();
    }));

    it('stays the link for an order', fakeAsync(() => {
      parse(query(aliased));
      const holder = firstOrder();

      expect(links(holder)).toEqual(['account / contact']);
      expect(choicesFor(holder).notes).toEqual([]);
      expect(fieldText('account', choicesFor(holder), holder)).toBe('account (contact)');
      expect(referenceOf(nodes('link-entity')[0], holder)).toBe('account');
      flush();
    }));

    it('is listed once for a condition when links of several queries have it', fakeAsync(() => {
      parse(query(aliased + link('name="lead" alias="x" link-type="exists"', link('name="task" alias="account"'))));

      expect(links(firstCondition()).filter(entry => entry.startsWith('account'))).toEqual(
        ['account / Same name as the main entity (off)']);
      expect(choicesFor(firstCondition()).notes.filter(note => note.startsWith('account is also'))).toHaveLength(1);
      flush();
    }));
  });

  describe('an alias that is the table of another link (PER-414)', () => {
    const unaliased = link('name="contact"');
    const aliased = link('name="lead" alias="contact"');

    for (const [order, body] of [['before', unaliased + aliased], ['after', aliased + unaliased]]) {
      it(`gives the name to the alias, with the unaliased link ${order} it`, fakeAsync(() => {
        parse(query(body));
        const [plain, named] = order === 'before' ? nodes('link-entity') : nodes('link-entity').reverse();

        for (const holder of [firstCondition(), firstOrder()]) {
          expect(links(holder).sort()).toEqual(['contact / Same name as another alias (off)', 'contact / lead']);
          expect(choicesFor(holder).links.filter(choice => choice.value === 'contact').map(shown)).toEqual(['contact / lead']);
          expect(choicesFor(holder).notes).toEqual(
            ['contact is also the alias of another link. Set an alias on the link that has none to choose it here.']);
          expect(referenceOf(plain, holder)).toBeNull();
          expect(referenceOf(named, holder)).toBe('contact');
        }
        flush();
      }));
    }
  });

  describe('an alias repeated beside a link of a subquery (PER-418)', () => {
    const repeated = link('name="contact" alias="v"');
    const subquery = link('name="lead" alias="e" link-type="exists"', link('name="task" alias="u"') + link('name="systemuser" alias="v"'));

    it('turns that link off for a condition and says which alias to change', fakeAsync(() => {
      parse(query(repeated + subquery));

      expect(links(firstCondition())).toContain('u / Alias v is used twice (off)');
      expect(choicesFor(firstCondition()).notes).toContain(
        'v is the alias of more than one link-entity. Set another alias on one of them to choose u here.');
      flush();
    }));
  });

  describe('one alias on links of several queries (PER-399)', () => {
    const subquery = link('name="lead" alias="x" link-type="exists"', link('name="task" alias="c"'));

    it('turns the alias off for a condition: Dataverse rejects it', fakeAsync(() => {
      parse(query(link('name="contact" alias="c"') + subquery));

      // The link x cannot be chosen either: c repeats beside its subquery (PER-418)
      expect(links(firstCondition())).toEqual(['c / 2 links with this alias (off)', 'x / Alias c is used twice (off)']);
      expect(referenceOf(nodes('link-entity')[0], firstCondition())).toBeNull();
      flush();
    }));

    it('offers the link of the main query for an order when it stands first', fakeAsync(() => {
      parse(query(link('name="contact" alias="c"') + subquery));
      const [main, , nested] = nodes('link-entity');

      expect(links(firstOrder())).toEqual(['c / contact']);
      expect(referenceOf(main, firstOrder())).toBe('c');
      expect(referenceOf(nested, firstOrder())).toBeNull();
      flush();
    }));

    it('turns the alias off for an order when the other link stands first', fakeAsync(() => {
      parse(query(subquery + link('name="contact" alias="c"')));

      expect(links(firstOrder())).toEqual(['c / 2 links with this alias (off)']);
      flush();
    }));

    it('has no entry for an order when one link only filters and the other is in a subquery', fakeAsync(() => {
      const filtering = `<filter>${link('name="contact" alias="c" link-type="any"')}</filter>`;
      parse(query(filtering + subquery));
      const [, , nested] = nodes('link-entity');

      expect(links(firstOrder())).toEqual([]);
      expect(referenceOf(nested, firstOrder())).toBeNull();
      expect(links(firstCondition())).toEqual(['x / lead', 'c / task']);
      flush();
    }));

    it('turns the alias off when a link of type any stands before the only link that can be named', fakeAsync(() => {
      parse(query(link('name="contact" alias="c" link-type="any"') + subquery));
      const [, , nested] = nodes('link-entity');

      expect(links(firstCondition())).toContain('c / 2 links with this alias (off)');
      expect(links(firstOrder())).toEqual([]);
      for (const holder of [firstCondition(), firstOrder()]) {
        expect(referenceOf(nested, holder)).toBeNull();
      }
      flush();
    }));
  });

  describe('the list', () => {
    it('starts with the entity of the node, then the links in the order of the tree, nested ones included', fakeAsync(() => {
      parse(query(link('name="contact" alias="c"', link('name="lead" alias="l"')) + link('name="task"')));
      const choices = choicesFor(firstCondition());

      expect(shown(choices.own)).toBe('account / Main entity');
      expect(choices.ownText).toBe('account (main entity)');
      expect(links(firstCondition())).toEqual(['c / contact', 'l / lead', 'task / No alias']);
      expect(choices.notes).toEqual([]);
      flush();
    }));

    it('is the same for an order', fakeAsync(() => {
      parse(query(link('name="contact" alias="c"')));
      expect(links(firstOrder())).toEqual(['c / contact']);
      flush();
    }));

    it('has no link without a link in the query', fakeAsync(() => {
      parse(query(''));
      expect(links(firstCondition())).toEqual([]);
      flush();
    }));

    it('says that the main entity has no name yet', fakeAsync(() => {
      parse(query(link('name="contact" alias="c"'), ''));
      const choices = choicesFor(firstCondition());

      expect(shown(choices.own)).toBe('No entity selected yet / Main entity');
      expect(choices.ownText).toBe('Main entity');
      flush();
    }));

    it('offers only the link itself inside a link-entity', fakeAsync(() => {
      parse(query(link('name="contact" alias="c"', `<filter>${condition}</filter>`) + link('name="lead" alias="l"')));
      const inside = nodes('condition')[0];
      const choices = choicesFor(inside);

      expect(shown(choices.own)).toBe('contact / This link');
      expect(choices.ownText).toBe('contact (this link)');
      expect(choices.links).toEqual([]);
      flush();
    }));

    it('disables a link that has no table yet', fakeAsync(() => {
      parse(query(link('alias="n"') + link('')));
      expect(links(firstCondition())).toEqual(['n / No entity selected yet (off)', 'New link / No entity selected yet (off)']);
      flush();
    }));

    it('shows two links to a table without an alias as one disabled entry, with a note', fakeAsync(() => {
      parse(query(link('name="contact"') + link('name="contact"') + link('name="lead"')));
      const choices = choicesFor(firstCondition());

      expect(choices.links.map(shown)).toEqual(['contact / 2 links without an alias (off)', 'lead / No alias']);
      expect(choices.notes).toEqual(['2 links to contact have no alias. Set an alias on one of them to choose it here.']);
      flush();
    }));

    it('disables the name of a table that another link has an alias for, because Dataverse counts both', fakeAsync(() => {
      parse(query(link('name="contact" alias="c"') + link('name="contact"')));
      const choices = choicesFor(firstCondition());

      expect(choices.links.map(shown)).toEqual(['c / contact', 'contact / Same table as another link (off)']);
      expect(choices.notes).toEqual(['More than one link goes to contact. Set an alias on the link that has none to choose it here.']);
      flush();
    }));

    it('shows links with one alias, whatever the case, as one disabled entry', fakeAsync(() => {
      parse(query(link('name="contact" alias="c"') + link('name="lead" alias="C"')));
      expect(links(firstCondition())).toEqual(['c / 2 links with this alias (off)']);
      flush();
    }));

    it('disables the name of a link that is the name of the main entity: Dataverse calls it ambiguous', fakeAsync(() => {
      parse(query(link('name="account"') + link('name="account" alias="a"')));
      const choices = choicesFor(firstCondition());

      expect(choices.links.map(shown)).toEqual(['account / Same table as another link (off)', 'a / account']);
      flush();
    }));

    it('does not list a link that only filters the parent rows, and an order does not list exists, in or crossapply', fakeAsync(() => {
      parse(query(
        link('name="contact" alias="a" link-type="any"') +
        `<filter>${link('name="lead" alias="f" link-type="any"')}</filter>` +
        link('name="task" alias="e" link-type="exists"') +
        link('name="note" alias="o" link-type="outer"')));

      expect(links(firstCondition())).toEqual(['e / task', 'o / note']);
      expect(links(firstOrder())).toEqual(['o / note']);
      flush();
    }));
  });

  describe('links an order cannot sort by, inside exists, in or cross apply (PER-406)', () => {
    const subquery = (body: string, type = 'exists') => link(`name="lead" alias="x" link-type="${type}"`, body);

    for (const type of ['exists', 'in', 'matchfirstrowusingcrossapply']) {
      it(`an order does not list a link inside a link of type ${type}, at any depth; a condition does`, fakeAsync(() => {
        parse(query(subquery(link('name="contact" alias="n"', link('name="task" alias="d"', order)), type)));
        const [, nested] = nodes('link-entity');

        expect(links(firstOrder())).toEqual([]);
        expect(links(firstCondition())).toEqual(['x / lead', 'n / contact', 'd / task']);
        expect(referenceOf(nested, nodes('order')[1])).toBeNull();
        expect(hintOf(nodes('order')[0])).toBeNull();
        flush();
      }));
    }

    it('turns off a table that a nested link has too: Dataverse counts both', fakeAsync(() => {
      parse(query(link('name="contact"') + subquery(link('name="contact"'))));
      const choices = choicesFor(firstOrder());

      expect(choices.links.map(shown)).toEqual(['contact / Same table as another link (off)']);
      expect(choices.notes).toEqual(['More than one link goes to contact. Set an alias on the link that has none to choose it here.']);
      expect(referenceOf(nodes('link-entity')[0], firstOrder())).toBeNull();
      flush();
    }));

    it('turns off a table that is also the alias of a nested link: the alias wins', fakeAsync(() => {
      parse(query(link('name="contact"') + subquery(link('name="task" alias="contact"'))));
      const choices = choicesFor(firstOrder());

      expect(choices.links.map(shown)).toEqual(['contact / Same name as another alias (off)']);
      expect(choices.notes).toEqual([
        'contact is also the alias of another link. Set an alias on the link that has none to choose it here.'
      ]);
      flush();
    }));
  });

  describe('the closed field', () => {
    it('shows an alias with its table, and anything else as it is', fakeAsync(() => {
      parse(query(link('name="contact" alias="c"') + link('name="lead"')));
      const node = firstCondition();
      const choices = choicesFor(node);

      expect(fieldText('', choices, node)).toBe('account (main entity)');
      expect(fieldText('c', choices, node)).toBe('c (contact)');
      expect(fieldText('lead', choices, node)).toBe('lead');
      expect(fieldText('zz', choices, node)).toBe('zz');
      flush();
    }));
  });

  describe('the name of a link', () => {
    it('is its alias, or its table without an alias, and is null when the link cannot be chosen', fakeAsync(() => {
      parse(query(link('name="contact" alias="c"') + link('name="lead"') + link('name="task"') + link('name="task"') + link('')));
      const found = nodes('link-entity');
      const owner = firstCondition();

      expect(found.map(candidate => referenceOf(candidate, owner))).toEqual(['c', 'lead', null, null, null]);
      flush();
    }));
  });

  describe('the hints', () => {
    const filterOf = (index = 0) => nodes('filter')[index];

    it('says that the filter of an outer link does not remove the rows of the main entity, and how to filter them', fakeAsync(() => {
      parse(query(link('name="contact" alias="c" link-type="outer"', `<filter>${condition}</filter>`)));
      const expected = 'Applied during the outer join, so it does not remove account rows. ' +
        'To filter them, add a condition to a filter of account with Entity set to c.';

      expect(hintOf(filterOf(0))).toBe(expected);
      expect(hintOf(nodes('condition')[0])).toBe(expected);
      flush();
    }));

    it('names the table when the link has no alias, and the main entity when it has no name', fakeAsync(() => {
      parse(query(link('name="contact" link-type="outer"', `<filter>${condition}</filter>`), ''));
      expect(hintOf(filterOf(0))).toBe(
        'Applied during the outer join, so it does not remove the main entity rows. ' +
        'To filter them, add a condition to a filter of the main entity with Entity set to contact.');
      flush();
    }));

    it('asks for an alias when the link cannot be chosen', fakeAsync(() => {
      parse(query(link('name="contact" link-type="outer"', `<filter>${condition}</filter>`) + link('name="contact"')));
      expect(hintOf(filterOf(0))).toContain('with Entity set to this link. Set an alias on the link first.');
      flush();
    }));

    for (const type of ['inner', '', 'exists', 'in', 'matchfirstrowusingcrossapply']) {
      it(`is not shown in a filter of a link of type "${type}"`, fakeAsync(() => {
        parse(query(link(`name="contact" alias="c"${type ? ` link-type="${type}"` : ''}`, `<filter>${condition}</filter>`)));
        expect(hintOf(filterOf(0))).toBeNull();
        flush();
      }));
    }

    it('is not shown in the filter of the main entity', fakeAsync(() => {
      parse(query(link('name="contact" alias="c" link-type="outer"')));
      expect(hintOf(filterOf(0))).toBeNull();
      expect(hintOf(firstCondition())).toBeNull();
      flush();
    }));

    it('is shown in a filter nested in the filter of an outer link: the nearest link counts', fakeAsync(() => {
      parse(query(link('name="contact" alias="c" link-type="outer"', `<filter><filter>${condition}</filter></filter>`)));
      expect(hintOf(filterOf(1))).toContain('Entity set to c.');
      flush();
    }));

    it('is not shown when the nearest link is not an outer one, whatever the link above it', fakeAsync(() => {
      parse(query(link('name="contact" alias="c" link-type="outer"', link('name="lead" alias="l" link-type="inner"', `<filter>${condition}</filter>`))));
      expect(hintOf(filterOf(0))).toBeNull();
      flush();
    }));

    it('is not shown in the filter of a link that only filters the parent rows', fakeAsync(() => {
      parse(query(link('name="contact" alias="c" link-type="any"', `<filter>${condition}</filter>`)));
      expect(hintOf(filterOf(0))).toBeNull();
      flush();
    }));

    it('says that the order of a link comes after the orders of the main entity, for every link type', fakeAsync(() => {
      for (const type of ['outer', 'inner', '']) {
        parse(query(link(`name="contact" alias="c"${type ? ` link-type="${type}"` : ''}`, order)));
        expect(hintOf(nodes('order')[1])).toBe(
          'Applied after the orders of account. To sort by this column earlier, add an order to account with Entity set to c.');
      }
      flush();
    }));

    it('is not shown for an order that Dataverse cannot sort by, nor for the order of the main entity', fakeAsync(() => {
      parse(query(link('name="contact" alias="c" link-type="exists"', order)));
      expect(hintOf(nodes('order')[0])).toBeNull();
      expect(hintOf(nodes('order')[1])).toBeNull();
      expect(nodes('order').length).toBe(2);
      flush();
    }));

    it('is not shown when the condition or the order has an Entity', fakeAsync(() => {
      parse(`<fetch><entity name="account">` +
        link('name="contact" alias="c" link-type="outer"', `<filter><condition entityname="x" attribute="name" operator="eq" value="1" /></filter><order entityname="x" attribute="name" />`) +
        `</entity></fetch>`);
      expect(hintOf(nodes('condition')[0])).toBeNull();
      expect(hintOf(nodes('order')[0])).toBeNull();
      expect(hintOf(nodes('filter')[0])).not.toBeNull();
      flush();
    }));
  });
});
