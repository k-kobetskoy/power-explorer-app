import { TestBed, fakeAsync, flush, tick } from '@angular/core/testing';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { xml } from '@codemirror/lang-xml';
import { NodeTreeService } from './node-tree.service';
import { QueryNode } from '../models/query-node';
import { QueryNodeData } from '../models/constants/query-node-data';
import { AttributeData } from '../models/constants/attribute-data';
import { XmlParseService } from './xml-parsing-services/xml-parse.service';
import { DuplicateAttributesService, DUPLICATE_ATTRIBUTES_STORAGE_KEY } from 'src/app/services/duplicate-attributes.service';
import { filterByName } from '../control-panel/query-forms/helpers/suggestions';
import { QueryWarnings, findQueryWarnings, usedSiblingNames } from './query-warnings';
import { provideQueryBuilderTesting } from './query-builder-test-providers';
import { AttributeEntityService } from './entity-services/attribute-entity.service';
import { of, throwError } from 'rxjs';

describe('query warnings', () => {
  let nodeTreeService: NodeTreeService;
  let parseService: XmlParseService;
  let view: EditorView;

  beforeEach(() => {
    localStorage.removeItem(DUPLICATE_ATTRIBUTES_STORAGE_KEY);
    TestBed.configureTestingModule({ providers: provideQueryBuilderTesting() });
    nodeTreeService = TestBed.inject(NodeTreeService);
    parseService = TestBed.inject(XmlParseService);
  });

  afterEach(() => {
    view?.destroy();
    localStorage.removeItem(DUPLICATE_ATTRIBUTES_STORAGE_KEY);
  });

  const root = () => nodeTreeService.getNodeTree().value.root;

  function parse(text: string): QueryNode {
    view?.destroy();
    view = new EditorView({ state: EditorState.create({ doc: text.trim(), extensions: [xml()] }) });
    expect(parseService.parseXmlManually(view).success).toBeTrue();
    return root();
  }

  const nodes = (tag: string) => {
    const result: QueryNode[] = [];
    for (let node = root().next; node; node = node.next) {
      if (node.tagName === tag) result.push(node);
    }
    return result;
  };

  const warned = (warnings: QueryWarnings, tag: string) => nodes(tag).map(node => warnings.has(node));

  it('flags every attribute of a group, ignoring case and spaces', fakeAsync(() => {
    const warnings = findQueryWarnings(parse(`
      <fetch><entity name="account">
        <attribute name="Name" /><attribute name=" name " /><attribute name="city" />
      </entity></fetch>`));
    expect(warned(warnings, 'attribute')).toEqual([true, true, false]);
    flush();
  }));

  it('treats an empty alias like a missing one', fakeAsync(() => {
    const warnings = findQueryWarnings(parse(`
      <fetch><entity name="account"><attribute name="name" /><attribute name="name" alias="" /></entity></fetch>`));
    expect(warned(warnings, 'attribute')).toEqual([true, true]);
    flush();
  }));

  it('does not flag the same name under different aliases', fakeAsync(() => {
    const warnings = findQueryWarnings(parse(`
      <fetch aggregate="true"><entity name="account">
        <attribute name="revenue" alias="a" aggregate="sum" /><attribute name="revenue" alias="b" aggregate="avg" />
      </entity></fetch>`));
    expect(warnings.size).toBe(0);
    flush();
  }));

  it('does not flag the same name under an entity and under a link-entity', fakeAsync(() => {
    const warnings = findQueryWarnings(parse(`
      <fetch><entity name="account"><attribute name="name" />
        <link-entity name="contact" from="parentcustomerid" to="accountid"><attribute name="name" /></link-entity>
      </entity></fetch>`));
    expect(warnings.size).toBe(0);
    flush();
  }));

  it('flags an order column used twice, ascending and descending alike', fakeAsync(() => {
    const warnings = findQueryWarnings(parse(`
      <fetch><entity name="account"><order attribute="name" /><order attribute="name" descending="true" /><order attribute="city" /></entity></fetch>`));
    expect(warned(warnings, 'order')).toEqual([true, true, false]);
    expect(warnings.get(nodes('order')[0])[0]).toContain('already used in another order');
    flush();
  }));

  it('does not report orders of different entityname as duplicates', fakeAsync(() => {
    const warnings = findQueryWarnings(parse(`
      <fetch><entity name="account"><order entityname="p" attribute="name" /><order attribute="name" /><link-entity name="contact" from="a" to="b" alias="p" /></entity></fetch>`));
    expect(warned(warnings, 'order')).toEqual([false, false]);
    flush();
  }));

  describe('values of an operator that takes none', () => {
    const conditionWarnings = (condition: string) =>
      findQueryWarnings(parse(`<fetch><entity name="account"><filter>${condition}</filter></entity></fetch>`));

    it('flags a value attribute, a valueof and a <value> child', fakeAsync(() => {
      const warnings = conditionWarnings(`
        <condition attribute="name" operator="null" value="x" />
        <condition attribute="name" operator="not-null" valueof="city" />
        <condition attribute="name" operator="today"><value>x</value></condition>`);

      expect(warned(warnings, 'condition')).toEqual([true, true, true]);
      expect(warnings.get(nodes('condition')[0])).toEqual([`The operator 'null' takes no value, but this condition has one`]);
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
      let result;
      nodeTreeService.validationResult$.subscribe(r => result = r);
      conditionWarnings(`<condition attribute="name" operator="null" value="x" />`);

      expect(result.isValid).toBeTrue();
      flush();
    }));
  });

  it('keeps a column selectable when only an order of another entityname uses it', fakeAsync(() => {
    parse(`
      <fetch><entity name="account"><order entityname="p" attribute="accountnumber" /><order /><link-entity name="contact" from="a" to="b" alias="p" /></entity></fetch>`);
    const [linked, empty] = nodes('order');
    expect(usedSiblingNames(empty, root()).has('accountnumber')).toBeFalse();
    expect(usedSiblingNames(linked, root()).size).toBe(0);
    flush();
  }));

  it('skips nodes without a name', fakeAsync(() => {
    const warnings = findQueryWarnings(parse(`
      <fetch><entity name="account"><attribute /><attribute /><order /><order /></entity></fetch>`));
    expect(warnings.size).toBe(0);
    flush();
  }));

  describe('alias collisions (PER-69)', () => {
    const link = (attributes: string, alias = '', children = '') =>
      `<link-entity name="contact" from="parentcustomerid" to="accountid"${alias ? ` alias="${alias}"` : ''}>${attributes}${children}</link-entity>`;
    const query = (body: string, fetchAttributes = '') =>
      `<fetch${fetchAttributes}><entity name="account">${body}</entity></fetch>`;

    it('flags two link-entities with the same alias, anywhere in the tree', fakeAsync(() => {
      const warnings = findQueryWarnings(parse(query(link('', 'c') + link('', 'other', link('', 'c')))));
      expect(warned(warnings, 'link-entity')).toEqual([true, false, true]);
      expect(warnings.get(nodes('link-entity')[0])[0]).toContain(`The alias 'c' is already used`);
      flush();
    }));

    it('flags a link-entity alias equal to the alias of the main entity', fakeAsync(() => {
      const warnings = findQueryWarnings(parse(
        `<fetch><entity name="account" alias="a">${link('', 'A')}</entity></fetch>`));
      expect(warned(warnings, 'entity')).toEqual([true]);
      expect(warned(warnings, 'link-entity')).toEqual([true]);
      flush();
    }));

    it('flags the same alias on attributes under different entities', fakeAsync(() => {
      const warnings = findQueryWarnings(parse(query(
        '<attribute name="name" alias="x" />' + link('<attribute name="city" alias="x" />'))));
      expect(warned(warnings, 'attribute')).toEqual([true, true]);
      expect(warnings.get(nodes('attribute')[0])[0]).toContain(`The column name 'x' is used by another attribute`);
      flush();
    }));

    it('flags an alias equal to the name of another column', fakeAsync(() => {
      const warnings = findQueryWarnings(parse(query(
        '<attribute name="city" alias="name" /><attribute name="name" />')));
      expect(warned(warnings, 'attribute')).toEqual([true, true]);
      flush();
    }));

    it('flags an aliased link-entity attribute named like a main entity column', fakeAsync(() => {
      const warnings = findQueryWarnings(parse(query(
        '<attribute name="name" />' + link('<attribute name="fullname" alias="name" />'))));
      expect(warned(warnings, 'attribute')).toEqual([true, true]);
      flush();
    }));

    it('ignores case', fakeAsync(() => {
      const warnings = findQueryWarnings(parse(query(
        '<attribute name="name" alias="X" /><attribute name="city" alias="x" />')));
      expect(warned(warnings, 'attribute')).toEqual([true, true]);
      flush();
    }));

    it('flags collisions in an aggregate query too', fakeAsync(() => {
      const warnings = findQueryWarnings(parse(query(
        '<attribute name="revenue" alias="t" aggregate="sum" /><attribute name="cost" alias="t" aggregate="sum" />',
        ' aggregate="true"')));
      expect(warned(warnings, 'attribute')).toEqual([true, true]);
      flush();
    }));

    it('does not flag different aliases of the same column', fakeAsync(() => {
      const warnings = findQueryWarnings(parse(query(
        '<attribute name="name" alias="a" /><attribute name="name" alias="b" />')));
      expect(warnings.size).toBe(0);
      flush();
    }));

    it('does not flag unaliased attributes of different entities', fakeAsync(() => {
      const warnings = findQueryWarnings(parse(query('<attribute name="name" />' + link('<attribute name="name" />'))));
      expect(warnings.size).toBe(0);
      flush();
    }));

    it('does not flag unaliased link-entity attributes of two links', fakeAsync(() => {
      const warnings = findQueryWarnings(parse(query(
        link('<attribute name="name" />', 'a') + link('<attribute name="name" />', 'b'))));
      expect(warnings.size).toBe(0);
      flush();
    }));

    it('does not flag an attribute alias equal to a link-entity alias', fakeAsync(() => {
      const warnings = findQueryWarnings(parse(query('<attribute name="name" alias="c" />' + link('', 'c'))));
      expect(warnings.size).toBe(0);
      flush();
    }));

    it('adds no second message for the same name and alias in one entity', fakeAsync(() => {
      const warnings = findQueryWarnings(parse(query(
        '<attribute name="name" alias="x" /><attribute name="name" alias="x" />')));
      nodes('attribute').forEach(node => expect(warnings.get(node).length).toBe(1));
      flush();
    }));

    it('adds both messages when a duplicate pair also collides with another column', fakeAsync(() => {
      const warnings = findQueryWarnings(parse(query(
        '<attribute name="name" alias="x" /><attribute name="name" alias="x" /><attribute name="city" alias="x" />')));
      expect(nodes('attribute').map(node => warnings.get(node).length)).toEqual([2, 2, 1]);
      flush();
    }));
  });

  describe('warnings$', () => {
    let latest: QueryWarnings;

    beforeEach(() => nodeTreeService.warnings$.subscribe(w => latest = w));

    it('follows edits, removal and Parse', fakeAsync(() => {
      const entity = root().next;
      const first = nodeTreeService.addNode(QueryNodeData.Attribute.NodeName, entity);
      const second = nodeTreeService.addNode(QueryNodeData.Attribute.NodeName, entity);
      first.setAttribute(AttributeData.Attribute.Name, 'name');
      second.setAttribute(AttributeData.Attribute.Name, 'city');
      expect(latest.size).toBe(0);

      second.setAttribute(AttributeData.Attribute.Name, 'name');
      expect(latest.has(first) && latest.has(second)).toBeTrue();

      nodeTreeService.removeNode(second);
      expect(latest.size).toBe(0);

      parse('<fetch><entity name="account"><attribute name="a" /><attribute name="a" /></entity></fetch>');
      expect(latest.size).toBe(2);
      flush();
    }));

    it('does not touch validation: a duplicate keeps the query valid', fakeAsync(() => {
      let valid: boolean;
      nodeTreeService.validationResult$.subscribe(r => valid = r.isValid);
      parse('<fetch><entity name="account"><attribute name="a" /><attribute name="a" /></entity></fetch>');
      tick(50);
      expect(latest.size).toBe(2);
      expect(valid).toBeTrue();
      flush();
    }));
  });

  describe('warnings$ and the types of a join (PER-96)', () => {
    let latest: QueryWarnings;
    let getJoinAttributes: jasmine.Spy;
    const column = (logicalName: string, attributeType: string) => ({ logicalName, displayName: '', attributeType });
    const xml = '<fetch><entity name="account"><link-entity name="contact" from="parentcustomerid" to="name" /></entity></fetch>';

    beforeEach(() => {
      getJoinAttributes = spyOn(TestBed.inject(AttributeEntityService), 'getJoinAttributes').and.callFake((name: string) => of(
        name === 'contact' ? [column('parentcustomerid', 'Lookup')] : [column('name', 'String'), column('accountid', 'Uniqueidentifier')]));
      nodeTreeService.warnings$.subscribe(w => latest = w);
    });

    const link = () => root().next.next;

    it('marks a link-entity whose From and To are of different types, and follows edits', fakeAsync(() => {
      parse(xml);
      tick(50);
      expect(latest.get(link())?.length).toBe(1);
      expect(latest.get(link())[0]).toContain("'parentcustomerid' (Lookup) and 'name' (String) have different types");

      link().setAttribute(AttributeData.Link.To, 'accountid');
      expect(latest.has(link())).toBeFalse();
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
      getJoinAttributes.and.returnValue(throwError(() => new Error('offline')));
      spyOn(console, 'error');
      parse(xml);
      tick(50);
      expect(latest.size).toBe(0);

      parse('<fetch><entity name="account"><attribute name="a" /><attribute name="a" /></entity></fetch>');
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

  describe('hidden suggestions', () => {
    let hidden: ReadonlySet<string>;

    const watch = (node: QueryNode) => nodeTreeService.hiddenSuggestions$(node).subscribe(h => hidden = h);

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
