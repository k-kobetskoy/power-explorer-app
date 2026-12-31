import type { Mock } from 'vitest';
import { TestBed, fakeAsync, flush, flushMicrotasks, tick } from '@angular/core/testing';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { xml } from '@codemirror/lang-xml';
import { QueryChecksService } from './query-checks.service';
import { currentChecks } from './query-checks-testing';
import { QueryNodeData } from '../models/constants/query-node-data';
import { AttributeData } from '../models/constants/attribute-data';
import { XmlParseService } from './xml-parsing-services/xml-parse.service';
import { DuplicateAttributesService, DUPLICATE_ATTRIBUTES_STORAGE_KEY } from 'src/app/services/duplicate-attributes.service';
import { filterByName } from '../control-panel/query-forms/helpers/suggestions';
import { hiddenSuggestions$, usedSiblingNames } from '../control-panel/query-forms/helpers/hidden-suggestions';
import { QueryStore } from '../store/query-store';
import { QueryWarnings, findWarnings, warningMessages } from '../core/warnings';
import { modelOf } from './query-model-testing';
import { provideQueryBuilderTesting } from './query-builder-test-providers';
import { AttributeEntityService } from './entity-services/attribute-entity.service';
import { EntityEntityService } from './entity-services/entity-entity.service';
import { SessionStore } from 'src/app/services/session-store';
import { EnvironmentModel } from 'src/app/models/environment-model';
import { of, throwError } from 'rxjs';
import { TestNode, TestQuery, testQuery } from './query-testing';
import { columnsFromAttributes } from 'src/app/components/query-builder/services/entity-services/columns-testing';

describe('query warnings', () => {
  let nodeTree: TestQuery;
  let parseService: XmlParseService;
  let view: EditorView;

  beforeEach(() => {
    localStorage.removeItem(DUPLICATE_ATTRIBUTES_STORAGE_KEY);
    TestBed.configureTestingModule({ providers: provideQueryBuilderTesting() });
    nodeTree = testQuery();
    parseService = TestBed.inject(XmlParseService);
  });

  afterEach(() => {
    view?.destroy();
    localStorage.removeItem(DUPLICATE_ATTRIBUTES_STORAGE_KEY);
  });

  const root = () => nodeTree.root;

  function parse(text: string): TestNode {
    view?.destroy();
    view = new EditorView({ state: EditorState.create({ doc: text.trim(), extensions: [xml()] }) });
    expect(parseService.parseXmlManually(view).success).toBe(true);
    return root();
  }

  const nodes = (tag: string) => {
    const result: TestNode[] = [];
    for (let node = root().next; node; node = node.next) {
      if (node.tagName === tag) result.push(node);
    }
    return result;
  };

  const warningsOf = (query: TestNode) => warningMessages(findWarnings(modelOf(query)));
  const warned = (warnings: QueryWarnings, tag: string) => nodes(tag).map(node => warnings.has(node.id));

  it('flags every attribute of a group, ignoring case and spaces', fakeAsync(() => {
    const warnings = warningsOf(parse(`
      <fetch><entity name="account">
        <attribute name="Name" /><attribute name=" name " /><attribute name="city" />
      </entity></fetch>`));
    expect(warned(warnings, 'attribute')).toEqual([true, true, false]);
    flush();
  }));

  it('treats an empty alias like a missing one', fakeAsync(() => {
    const warnings = warningsOf(parse(`
      <fetch><entity name="account"><attribute name="name" /><attribute name="name" alias="" /></entity></fetch>`));
    expect(warned(warnings, 'attribute')).toEqual([true, true]);
    flush();
  }));

  it('does not flag the same name under different aliases', fakeAsync(() => {
    const warnings = warningsOf(parse(`
      <fetch aggregate="true"><entity name="account">
        <attribute name="revenue" alias="a" aggregate="sum" /><attribute name="revenue" alias="b" aggregate="avg" />
      </entity></fetch>`));
    expect(warnings.size).toBe(0);
    flush();
  }));

  it('does not flag the same name under an entity and under a link-entity', fakeAsync(() => {
    const warnings = warningsOf(parse(`
      <fetch><entity name="account"><attribute name="name" />
        <link-entity name="contact" from="parentcustomerid" to="accountid"><attribute name="name" /></link-entity>
      </entity></fetch>`));
    expect(warnings.size).toBe(0);
    flush();
  }));

  it('flags an order column used twice, ascending and descending alike', fakeAsync(() => {
    const warnings = warningsOf(parse(`
      <fetch><entity name="account"><order attribute="name" /><order attribute="name" descending="true" /><order attribute="city" /></entity></fetch>`));
    expect(warned(warnings, 'order')).toEqual([true, true, false]);
    expect(warnings.get(nodes('order')[0].id)![0]).toContain('already used in another order');
    flush();
  }));

  it('does not report orders of different entityname as duplicates', fakeAsync(() => {
    const warnings = warningsOf(parse(`
      <fetch><entity name="account"><order entityname="p" attribute="name" /><order attribute="name" /><link-entity name="contact" from="a" to="b" alias="p" /></entity></fetch>`));
    expect(warned(warnings, 'order')).toEqual([false, false]);
    flush();
  }));

  describe('values of an operator that takes none', () => {
    const conditionWarnings = (condition: string) =>
      warningsOf(parse(`<fetch><entity name="account"><filter>${condition}</filter></entity></fetch>`));

    it('flags a value attribute, a valueof and a <value> child', fakeAsync(() => {
      const warnings = conditionWarnings(`
        <condition attribute="name" operator="null" value="x" />
        <condition attribute="name" operator="not-null" valueof="city" />
        <condition attribute="name" operator="today"><value>x</value></condition>`);

      expect(warned(warnings, 'condition')).toEqual([true, true, true]);
      expect(warnings.get(nodes('condition')[0].id)).toEqual([`The operator 'null' takes no value, but this condition has one`]);
      flush();
    }));

    it('ignores the case of the operator', fakeAsync(() => {
      const warnings = conditionWarnings(`<condition attribute="name" operator="NULL" value="x" />`);

      expect(warned(warnings, 'condition')).toEqual([true]);
      flush();
    }));

    it('does not flag a condition without a value, or a blank one', fakeAsync(() => {
      const warnings = conditionWarnings(`
        <condition attribute="name" operator="null" />
        <condition attribute="name" operator="null" value="  " />
        <condition attribute="name" operator="null"><value></value></condition>`);

      expect(warnings.size).toBe(0);
      flush();
    }));

    it('does not flag operators that take a value', fakeAsync(() => {
      const warnings = conditionWarnings(`
        <condition attribute="name" operator="eq" value="x" />
        <condition attribute="name" operator="in"><value>x</value></condition>`);

      expect(warnings.size).toBe(0);
      flush();
    }));

    it('does not block Execute: the tree stays valid', fakeAsync(() => {
      conditionWarnings(`<condition attribute="name" operator="null" value="x" />`);

      expect(currentChecks().canExecute).toBe(true);
      flush();
    }));
  });

  it('keeps a column selectable when only an order of another entityname uses it', fakeAsync(() => {
    parse(`
      <fetch><entity name="account"><order entityname="p" attribute="accountnumber" /><order /><link-entity name="contact" from="a" to="b" alias="p" /></entity></fetch>`);
    const [linked, empty] = nodes('order');
    expect(usedSiblingNames(modelOf(root()), empty.id).has('accountnumber')).toBe(false);
    expect(usedSiblingNames(modelOf(root()), linked.id).size).toBe(0);
    flush();
  }));

  it('skips nodes without a name', fakeAsync(() => {
    const warnings = warningsOf(parse(`
      <fetch><entity name="account"><attribute /><attribute /><order /><order /></entity></fetch>`));
    expect(warnings.size).toBe(0);
    flush();
  }));

  describe('warnings$', () => {
    let latest: QueryWarnings;

    beforeEach(() => TestBed.inject(QueryChecksService).warnings$.subscribe(w => latest = w));

    it('follows edits, removal and Parse', fakeAsync(() => {
      const entity = root().next;
      const first = nodeTree.addNode(QueryNodeData.Attribute.NodeName, entity);
      const second = nodeTree.addNode(QueryNodeData.Attribute.NodeName, entity);
      first.setAttribute(AttributeData.Attribute.Name, 'name');
      second.setAttribute(AttributeData.Attribute.Name, 'city');
      tick();
      expect(latest.size).toBe(0);

      second.setAttribute(AttributeData.Attribute.Name, 'name');
      tick();
      expect(latest.has(first.id) && latest.has(second.id)).toBe(true);

      nodeTree.removeNode(second);
      tick();
      expect(latest.size).toBe(0);

      parse('<fetch><entity name="account"><attribute name="a" /><attribute name="a" /></entity></fetch>');
      tick();
      expect(latest.size).toBe(2);
      flush();
    }));

    it('does not touch validation: a duplicate keeps the query valid', fakeAsync(() => {
      let valid!: boolean;
      TestBed.inject(QueryChecksService).checks$.subscribe(checks => valid = checks.canExecute);
      parse('<fetch><entity name="account"><attribute name="a" /><attribute name="a" /></entity></fetch>');
      tick(50);
      expect(latest.size).toBe(2);
      expect(valid).toBe(true);
      flush();
    }));
  });

  describe('warnings$ and the types of a join (PER-96)', () => {
    let latest: QueryWarnings;
    let getJoinColumns: Mock;
    const column = (logicalName: string, attributeType: string) => ({ logicalName, displayName: '', attributeType });
    const xml = '<fetch><entity name="account"><link-entity name="contact" from="parentcustomerid" to="name" /></entity></fetch>';

    beforeEach(() => {
      // The warnings read the metadata of the validation, which there is only with an environment
      TestBed.inject(SessionStore).setEnvironment({ url: 'https://org.example.com' } as EnvironmentModel);
      const entity = (logicalName: string) => ({ logicalName, entitySetName: `${logicalName}s`, displayName: '' });
      vi.spyOn(TestBed.inject(EntityEntityService), 'getEntities').mockReturnValue(of([entity('account'), entity('contact')]));
      vi.spyOn(TestBed.inject(AttributeEntityService), 'getAttributes').mockImplementation((name: string) => of(
        (name === 'contact' ? [column('parentcustomerid', 'Lookup')] : [column('name', 'String'), column('accountid', 'Uniqueidentifier')])));
      vi.spyOn(TestBed.inject(AttributeEntityService), 'getColumns').mockImplementation(columnsFromAttributes(TestBed.inject(AttributeEntityService)));
      getJoinColumns = vi.spyOn(TestBed.inject(AttributeEntityService), 'getJoinColumns').mockImplementation((name: string) => of({
        usable: name === 'contact' ? [column('parentcustomerid', 'Lookup')] : [column('name', 'String'), column('accountid', 'Uniqueidentifier')],
        unsupported: []
      }));
      TestBed.inject(QueryChecksService).warnings$.subscribe(w => latest = w);
    });

    const link = () => root().next!.next;

    it('marks a link-entity whose From and To are of different types, and follows edits', fakeAsync(() => {
      parse(xml);
      tick(50);
      expect(latest.get(link()!.id)?.length).toBe(1);
      expect(latest.get(link()!.id)![0]).toContain("'parentcustomerid' (Lookup) and 'name' (String) have different types");

      link()!.setAttribute(AttributeData.Link.To, 'accountid');
      tick();
      expect(latest.has(link()!.id)).toBe(false);
      flush();
    }));

    it('keeps the warnings of PER-61 next to it', fakeAsync(() => {
      parse('<fetch><entity name="account"><attribute name="a" /><attribute name="a" />' +
        '<link-entity name="contact" from="parentcustomerid" to="name" /></entity></fetch>');
      tick(50);
      expect(latest.size).toBe(3);
      flush();
    }));

    it('gives no warning when the columns cannot be loaded, and does not end the stream', fakeAsync(() => {
      getJoinColumns.mockReturnValue(throwError(() => new Error('offline')));
      vi.spyOn(console, 'error').mockReturnValue(undefined);
      parse(xml);
      tick(50);
      expect(latest.size).toBe(0);

      parse('<fetch><entity name="account"><attribute name="a" /><attribute name="a" /></entity></fetch>');
      tick();
      expect(latest.size).toBe(2);
      flush();
    }));

    it('says nothing while From or To is empty', fakeAsync(() => {
      parse('<fetch><entity name="account"><link-entity name="contact" from="parentcustomerid" /></entity></fetch>');
      tick(50);
      expect(latest.size).toBe(0);
      flush();
    }));
  });

  describe('link-entity types and limits (PER-149)', () => {
    const entity = (body: string) => `<fetch><entity name="account">${body}</entity></fetch>`;
    const typed = (type: string, children: string) =>
      entity(`<link-entity name="contact" from="parentcustomerid" to="accountid" link-type="${type}">${children}</link-entity>`);
    const link = (alias: string, nested = '', type = '') =>
      `<link-entity name="contact" from="parentcustomerid" to="accountid" alias="${alias}"${type && ` link-type="${type}"`}>${nested}</link-entity>`;
    const links = (count: number, prefix = 'l') => Array.from({ length: count }, (_, i) => link(`${prefix}${i + 1}`)).join('');
    const messages = (warnings: QueryWarnings, tag: string) => nodes(tag).map(node => warnings.get(node.id) ?? []);

    describe('columns of a link-entity of type exists or in', () => {
      it('marks an attribute and an all-attributes of exists, and says Dataverse rejects them', fakeAsync(() => {
        const warnings = warningsOf(parse(typed('exists', '<attribute name="fullname" /><all-attributes />')));

        const message = "A link-entity of type 'exists' cannot return columns: Dataverse rejects a query that selects them";
        expect(messages(warnings, 'attribute')[0]).toContain(message);
        expect(messages(warnings, 'all-attributes')[0]).toContain(message);
        expect(warned(warnings, 'link-entity')).toEqual([false]);
        flush();
      }));

      it('names the type in the message for in, ignoring the case of the type', fakeAsync(() => {
        const warnings = warningsOf(parse(typed('IN', '<attribute name="fullname" />')));

        expect(messages(warnings, 'attribute')[0][0]).toContain("'in'");
        flush();
      }));

      it('does not mark an attribute without a name, a link without columns or the other types', fakeAsync(() => {
        expect(warningsOf(parse(typed('exists', '<attribute name=" " />'))).size).toBe(0);
        expect(warningsOf(parse(typed('exists', ''))).size).toBe(0);
        for (const type of ['inner', 'outer', 'any', 'not any', 'all', 'not all', 'matchfirstrowusingcrossapply']) {
          expect(warningsOf(parse(typed(type, '<attribute name="fullname" />'))).size, type).toBe(0);
        }
        flush();
      }));

      it('does not mark the columns of the entity or of a link nested in an exists link', fakeAsync(() => {
        const warnings = warningsOf(parse(entity(
          '<attribute name="name" /><link-entity name="contact" from="a" to="b" link-type="exists">' +
          '<link-entity name="team" from="a" to="b"><attribute name="y" /></link-entity></link-entity>')));

        expect(warnings.size).toBe(0);
        flush();
      }));

      it('does not block Execute: the tree stays valid', fakeAsync(() => {
        parse(typed('exists', '<attribute name="fullname" />'));
        tick(50);

        expect(currentChecks().canExecute).toBe(true);
        flush();
      }));
    });

    describe('empty From and To', () => {
      const message = 'From and To are empty: this works only when a system many-to-many relationship links the two tables';
      const pair = (attributes: string) => entity(`<link-entity name="team"${attributes}/>`);

      it('marks a link-entity with an entity and neither From nor To', fakeAsync(() => {
        const warnings = warningsOf(parse(pair('')));

        expect(messages(warnings, 'link-entity')).toEqual([[message]]);
        flush();
      }));

      it('treats blank values as empty', fakeAsync(() => {
        expect(warningsOf(parse(pair(' from=" " to=""'))).size).toBe(1);
        flush();
      }));

      it('does not mark a link-entity with only From or only To', fakeAsync(() => {
        expect(warningsOf(parse(pair(' from="teamid"'))).size).toBe(0);
        expect(warningsOf(parse(pair(' to="systemuserid"'))).size).toBe(0);
        flush();
      }));

      it('does not mark a link-entity without an entity: the node shows its own error', fakeAsync(() => {
        expect(warningsOf(parse(entity('<link-entity />'))).size).toBe(0);
        expect(warningsOf(parse(entity('<link-entity name="" />'))).size).toBe(0);
        flush();
      }));

      it('does not mark the pair that the form writes for an N:N relationship', fakeAsync(() => {
        const warnings = warningsOf(parse(entity(
          '<link-entity name="teammembership" from="systemuserid" to="systemuserid" intersect="true" visible="false">' +
          '<link-entity name="team" from="teamid" to="teamid" /></link-entity>')));

        expect(warnings.size).toBe(0);
        flush();
      }));

      it('follows the edit of From and the clearing of the entity', fakeAsync(() => {
        let latest!: QueryWarnings;
        TestBed.inject(QueryChecksService).warnings$.subscribe(w => latest = w);
        parse(pair(''));
        const node = nodes('link-entity')[0];
        tick();
        expect(latest.has(node.id)).toBe(true);

        node.setAttribute(AttributeData.Link.From, 'teamid');
        tick();
        expect(latest.has(node.id)).toBe(false);

        node.setAttribute(AttributeData.Link.From, '');
        tick();
        expect(latest.has(node.id)).toBe(true);

        node.setAttribute(AttributeData.Link.Entity, '');
        tick();
        expect(latest.has(node.id)).toBe(false);
        flush();
      }));
    });

    describe('more than 15 link-entities', () => {
      const message = (count: number) => `The query has ${count} link-entities; Dataverse allows at most 15`;

      it('says nothing for 15', fakeAsync(() => {
        expect(warningsOf(parse(entity(links(15)))).size).toBe(0);
        flush();
      }));

      it('marks the 16th only, with the number of links of the query', fakeAsync(() => {
        const warnings = warningsOf(parse(entity(links(16))));

        expect(messages(warnings, 'link-entity').map(list => list.length)).toEqual([...Array(15).fill(0), 1]);
        expect(messages(warnings, 'link-entity')[15]).toEqual([message(16)]);
        flush();
      }));

      it('marks the 16th and the following ones', fakeAsync(() => {
        const warnings = warningsOf(parse(entity(links(18))));

        expect(messages(warnings, 'link-entity').map(list => list.length)).toEqual([...Array(15).fill(0), 1, 1, 1]);
        expect(messages(warnings, 'link-entity')[17]).toEqual([message(18)]);
        flush();
      }));

      it('counts nested links in the order of the document', fakeAsync(() => {
        // 8 flat, then 8 nested in the last one: the 16th in document order is the deepest one
        const warnings = warningsOf(parse(entity(links(7) + link('last', links(8, 'n')))));

        expect(warned(warnings, 'link-entity').filter(Boolean).length).toBe(1);
        expect(warned(warnings, 'link-entity')[15]).toBe(true);
        flush();
      }));

      it('does not count the links inside a filter', fakeAsync(() => {
        const inFilter = Array.from({ length: 5 }, (_, i) => link(`f${i}`, '', 'any')).join('');
        const warnings = warningsOf(parse(entity(links(15) + `<filter>${inFilter}</filter>`)));

        expect(warnings.size).toBe(0);
        flush();
      }));

      it('does not count a link nested in a link inside a filter either', fakeAsync(() => {
        const warnings = warningsOf(parse(entity(links(15) + `<filter>${link('f', link('g'), 'any')}</filter>`)));

        expect(warnings.size).toBe(0);
        flush();
      }));

      it('goes away after a link is deleted, and comes back with the next one', fakeAsync(() => {
        let latest!: QueryWarnings;
        TestBed.inject(QueryChecksService).warnings$.subscribe(w => latest = w);
        parse(entity(links(16)));
        const all = nodes('link-entity');
        tick();
        expect(latest.has(all[15].id)).toBe(true);

        nodeTree.removeNode(all[3]);
        tick();
        expect(latest.size).toBe(0);

        nodeTree.addNode(QueryNodeData.Link.NodeName, root().next);
        tick();
        expect(latest.size).toBe(1);
        flush();
      }));
    });
  });

  describe('distinct without an order (PER-179)', () => {
    const MESSAGE = 'Distinct without an order: rows may come in random order, so loading more pages can repeat or miss rows. Add an order';
    const query = (fetchAttributes: string, body: string) =>
      `<fetch ${fetchAttributes}><entity name="account"><attribute name="name" />${body}</entity></fetch>`;
    const fetchWarnings = (text: string) => {
      const warnings = warningsOf(parse(text));
      return warnings.get(root().id) ?? [];
    };

    it('marks the fetch node, for distinct true and 1', fakeAsync(() => {
      expect(fetchWarnings(query('distinct="true"', ''))).toEqual([MESSAGE]);
      expect(fetchWarnings(query('distinct="1"', ''))).toEqual([MESSAGE]);
      expect(warningsOf(root()).size).toBe(1);
      flush();
    }));

    it('does not mark a query without distinct or with distinct off', fakeAsync(() => {
      expect(fetchWarnings(query('', ''))).toEqual([]);
      expect(fetchWarnings(query('distinct="false"', ''))).toEqual([]);
      expect(fetchWarnings(query('distinct="0"', ''))).toEqual([]);
      flush();
    }));

    it('does not mark a query with top', fakeAsync(() => {
      expect(fetchWarnings(query('distinct="true" top="5"', ''))).toEqual([]);
      flush();
    }));

    it('does not mark an aggregate query', fakeAsync(() => {
      expect(fetchWarnings(query('distinct="true" aggregate="true"', ''))).toEqual([]);
      flush();
    }));

    it('is cleared by an order with an attribute or an alias', fakeAsync(() => {
      expect(fetchWarnings(query('distinct="true"', '<order attribute="name" />'))).toEqual([]);
      expect(fetchWarnings(query('distinct="true"', '<order alias="total" />'))).toEqual([]);
      flush();
    }));

    it('is not cleared by an empty order', fakeAsync(() => {
      expect(fetchWarnings(query('distinct="true"', '<order />'))).toEqual([MESSAGE]);
      flush();
    }));

    it('is cleared by an order in a link-entity', fakeAsync(() => {
      const linked = '<link-entity name="contact" from="a" to="b" alias="c"><order attribute="fullname" /></link-entity>';
      expect(fetchWarnings(query('distinct="true"', linked))).toEqual([]);
      flush();
    }));

    it('follows the tree and does not block Execute', fakeAsync(() => {
      let latest!: QueryWarnings;
      TestBed.inject(QueryChecksService).warnings$.subscribe(w => latest = w);
      parse(query('distinct="true"', ''));
      tick(50);
      expect(latest.get(root().id)).toEqual([MESSAGE]);
      expect(currentChecks().canExecute).toBe(true);

      const order = nodeTree.addNode(QueryNodeData.Order.NodeName, root().next);
      tick();
      expect(latest.has(root().id)).toBe(true);

      order.setAttribute(AttributeData.Order.Attribute, 'name');
      tick();
      expect(latest.has(root().id)).toBe(false);
      flush();
    }));
  });

  describe('hidden suggestions', () => {
    let hidden: ReadonlySet<string>;

    const watch = (node: TestNode) =>
      hiddenSuggestions$(TestBed.inject(QueryStore), TestBed.inject(DuplicateAttributesService), node.id).subscribe(h => hidden = h);

    const setup = (text: string) => {
      parse(text);
      return nodes('attribute');
    };

    const xmlWithTwo = '<fetch><entity name="account"><attribute name="name" /><attribute name="city" /></entity></fetch>';

    it('hides nothing in Mark mode', fakeAsync(() => {
      watch(setup(xmlWithTwo)[0]);
      expect(hidden.size).toBe(0);
      flush();
    }));

    it('hides what the neighbours use, but not the own name, in Hide mode', fakeAsync(() => {
      TestBed.inject(DuplicateAttributesService).setMode('hide');
      const [name] = setup(xmlWithTwo);
      watch(name);
      expect([...hidden]).toEqual(['city']);
      flush();
    }));

    it('follows the setting and the tree', fakeAsync(() => {
      const service = TestBed.inject(DuplicateAttributesService);
      const [name, city] = setup(xmlWithTwo);
      watch(name);
      service.setMode('hide');
      expect([...hidden]).toEqual(['city']);
      city.setAttribute(AttributeData.Attribute.Name, 'phone');
      flushMicrotasks();
      expect([...hidden]).toEqual(['phone']);
      flush();
    }));

    it('hides nothing for attributes of an aggregate query', fakeAsync(() => {
      TestBed.inject(DuplicateAttributesService).setMode('hide');
      watch(setup('<fetch aggregate="true"><entity name="account"><attribute name="name" /><attribute name="city" /></entity></fetch>')[0]);
      expect(hidden.size).toBe(0);
      flush();
    }));

    it('hides order columns taken by other orders', fakeAsync(() => {
      TestBed.inject(DuplicateAttributesService).setMode('hide');
      parse('<fetch><entity name="account"><order attribute="name" /><order attribute="city" /></entity></fetch>');
      watch(nodes('order')[1]);
      expect([...hidden]).toEqual(['name']);
      flush();
    }));

    it('filterByName drops hidden items before the limit', () => {
      const items = Array.from({ length: 60 }, (_, i) => ({ logicalName: `a${i}`, displayName: `A ${i}` }));
      const result = filterByName(items, '', new Set(['a0', 'a1']));
      expect(result.length).toBe(50);
      expect(result.map(i => i.logicalName)).not.toContain('a0');
      expect(result[0].logicalName).toBe('a2');
    });
  });
});
