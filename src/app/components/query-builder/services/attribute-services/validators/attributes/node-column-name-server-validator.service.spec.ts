import { TestBed, fakeAsync, flush } from '@angular/core/testing';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { xml } from '@codemirror/lang-xml';
import { Observable, Subject, Subscription, of, throwError } from 'rxjs';
import { AttributeData } from '../../../../models/constants/attribute-data';
import { QueryNode } from '../../../../models/query-node';
import { AttributeEntityService } from '../../../entity-services/attribute-entity.service';
import { EntityEntityService } from '../../../entity-services/entity-entity.service';
import { NodeTreeService } from '../../../node-tree.service';
import { provideQueryBuilderTesting } from '../../../query-builder-test-providers';
import { ValidationResult } from '../../../validation.service';
import { XmlParseService } from '../../../xml-parsing-services/xml-parse.service';

const COLUMNS: { [entity: string]: string[] } = {
  account: ['accountid', 'name', 'revenue'],
  contact: ['contactid', 'fullname'],
};

describe('NodeColumnNameServerValidatorService', () => {
  let nodeTree: NodeTreeService;
  let parseService: XmlParseService;
  let view: EditorView;
  let subscriptions: Subscription[];
  let columnLoads: string[];
  let hasActiveEnvironment: boolean;
  let entityListFails: boolean;

  function parse(text: string): void {
    view?.destroy();
    view = new EditorView({ state: EditorState.create({ doc: text, extensions: [xml()] }) });
    expect(parseService.parseXmlManually(view).success).toBe(true);
  }

  function first(tagName: string): QueryNode {
    return [...nodeTree.getNodeTree().value].find(node => node.tagName === tagName)!;
  }

  /** The last validation result of the `attribute` (or another attribute) of the first condition or order. */
  function columnResult(tagName: 'condition' | 'order', attributeName = 'attribute'): () => ValidationResult {
    let result: ValidationResult;
    const column: Observable<ValidationResult> = first(tagName).findAttribute(attributeName)!.validationResult$;
    subscriptions.push(column.subscribe(value => result = value));
    return () => result;
  }

  const query = (inner: string, link = '', fetchAttributes = '') =>
    `<fetch ${fetchAttributes}><entity name="account"><attribute name="name"/>${inner}${link}</entity></fetch>`;
  const contactLink = '<link-entity name="contact" from="contactid" to="primarycontactid" alias="c"><attribute name="fullname"/></link-entity>';
  const condition = (attributes: string) => `<filter><condition ${attributes} operator="eq" value="x"/></filter>`;

  beforeEach(() => {
    columnLoads = [];
    hasActiveEnvironment = true;
    entityListFails = false;
    subscriptions = [];
    const changes$ = new Subject<void>();
    const attributeService = {
      changes$,
      get hasActiveEnvironment() { return hasActiveEnvironment; },
      getAttributes: (entity: string) => {
        columnLoads.push(entity);
        return of((COLUMNS[entity] ?? []).map(logicalName => ({ logicalName })));
      },
      getJoinAttributes: () => of([]),
    };
    const entityService = {
      changes$,
      get hasActiveEnvironment() { return hasActiveEnvironment; },
      getEntities: () => entityListFails ? throwError(() => new Error('offline')) : of(Object.keys(COLUMNS).map(logicalName => ({ logicalName }))),
    };
    TestBed.configureTestingModule({
      providers: [
        ...provideQueryBuilderTesting(),
        { provide: AttributeEntityService, useValue: attributeService },
        { provide: EntityEntityService, useValue: entityService },
      ]
    });
    nodeTree = TestBed.inject(NodeTreeService);
    // The load counts include the checks of the whole query
    nodeTree.validationResult$.subscribe();
    parseService = TestBed.inject(XmlParseService);
  });

  afterEach(() => {
    subscriptions.forEach(subscription => subscription.unsubscribe());
    view?.destroy();
  });

  describe('a condition without entityname', () => {
    it('accepts a column of the parent entity', fakeAsync(() => {
      parse(query(condition('attribute="revenue"')));
      const result = columnResult('condition');
      expect(result().isValid).toBe(true);
      flush();
    }));

    it('rejects a column that the parent entity does not have', fakeAsync(() => {
      parse(query(condition('attribute="revnue"')));
      const result = columnResult('condition');
      expect(result().errors).toEqual(["'revnue' is not a valid attribute."]);
      flush();
    }));

    it('rejects a column of a link-entity', fakeAsync(() => {
      parse(query(condition('attribute="fullname"'), contactLink));
      const result = columnResult('condition');
      expect(result().isValid).toBe(false);
      flush();
    }));

    it('takes an empty column for valid: the required parts of the condition ask for it', fakeAsync(() => {
      parse(query(condition('attribute=""')));
      const result = columnResult('condition');
      expect(result().isValid).toBe(true);
      flush();
    }));

    it('follows the name being fixed, without a reload', fakeAsync(() => {
      parse(query(condition('attribute="revnue"')));
      const result = columnResult('condition');
      expect(result().isValid).toBe(false);

      first('condition').setAttribute(AttributeData.Condition.Attribute, 'revenue');
      expect(result().isValid).toBe(true);
      flush();
    }));

    it('is valid while there is no environment', fakeAsync(() => {
      hasActiveEnvironment = false;
      parse(query(condition('attribute="revnue"')));
      const result = columnResult('condition');
      expect(result().isValid).toBe(true);
      flush();
    }));

    it('asks the user to fix the entity when its name is not valid', fakeAsync(() => {
      parse(query(condition('attribute="revenue"')).replace('name="account"', 'name="accont"'));
      const result = columnResult('condition');
      expect(result().errors).toEqual(['The entity of this column is not valid']);
      flush();
    }));

    it('says that the entity could not be checked, not that it is not valid, when the entity list does not load (PER-153)', fakeAsync(() => {
      entityListFails = true;
      parse(query(condition('attribute="revenue"')));
      const result = columnResult('condition');
      expect(result().errors).toEqual(['The entity of this column could not be checked']);
      flush();
    }));

    it('follows a change of the entity name', fakeAsync(() => {
      parse(query(condition('attribute="fullname"')));
      const result = columnResult('condition');
      expect(result().isValid).toBe(false);

      first('entity').setAttribute(AttributeData.Entity.Name, 'contact');
      expect(result().isValid).toBe(true);
      flush();
    }));
  });

  describe('a condition with entityname', () => {
    it('checks the column against the link-entity with that alias', fakeAsync(() => {
      parse(query(condition('entityname="c" attribute="fullname"'), contactLink));
      const result = columnResult('condition');
      expect(result().isValid).toBe(true);
      flush();
    }));

    it('rejects a column that only the main entity has', fakeAsync(() => {
      parse(query(condition('entityname="c" attribute="revenue"'), contactLink));
      const result = columnResult('condition');
      expect(result().errors).toEqual(["'revenue' is not a valid attribute."]);
      flush();
    }));

    it('takes the name of a link-entity that has no alias', fakeAsync(() => {
      parse(query(condition('entityname="contact" attribute="fullname"'), contactLink.replace(' alias="c"', '')));
      const result = columnResult('condition');
      expect(result().isValid).toBe(true);
      flush();
    }));

    it('takes the name of a link-entity that has an alias: Dataverse runs it', fakeAsync(() => {
      parse(query(condition('entityname="contact" attribute="fullname"'), contactLink));
      const result = columnResult('condition');
      expect(result().isValid).toBe(true);

      first('condition').setAttribute(AttributeData.Condition.Attribute, 'revenue');
      expect(result().errors).toEqual(["'revenue' is not a valid attribute."]);
      flush();
    }));

    it('takes the name of the main entity and checks the column against it', fakeAsync(() => {
      parse(query(condition('entityname="account" attribute="revenue"'), contactLink));
      const result = columnResult('condition');
      expect(result().isValid).toBe(true);

      first('condition').setAttribute(AttributeData.Condition.Attribute, 'fullname');
      expect(result().errors).toEqual(["'fullname' is not a valid attribute."]);
      flush();
    }));

    it('reports an entityname that no entity answers to on entityname, and leaves its column alone', fakeAsync(() => {
      parse(query(condition('entityname="zz" attribute="fullname"'), contactLink));
      const entityName = columnResult('condition', 'entityname');
      const column = columnResult('condition');
      expect(entityName().errors).toEqual(["No link-entity with alias or name 'zz'."]);
      expect(column().isValid).toBe(true);
      flush();
    }));

    it('reports an entityname that no entity answers to even when the column is empty', fakeAsync(() => {
      parse(query(condition('entityname="zz" attribute=""'), contactLink));
      const entityName = columnResult('condition', 'entityname');
      expect(entityName().isValid).toBe(false);
      flush();
    }));

    it('takes an empty entityname for valid: it means the parent entity', fakeAsync(() => {
      parse(query(condition('entityname="" attribute="fullname"'), contactLink));
      const entityName = columnResult('condition', 'entityname');
      expect(entityName().isValid).toBe(true);
      flush();
    }));

    it('gives no false error when the condition stands before its link-entity in the XML', fakeAsync(() => {
      const text = `<fetch><entity name="account"><attribute name="name"/>${condition('entityname="c" attribute="fullname"')}${contactLink}</entity></fetch>`;
      expect(text.indexOf('<condition')).toBeLessThan(text.indexOf('<link-entity'));
      parse(text);
      const result = columnResult('condition');
      expect(result().isValid).toBe(true);
      flush();
    }));

    it('follows the alias of the link-entity being changed, and being changed back', fakeAsync(() => {
      parse(query(condition('entityname="c" attribute="fullname"'), contactLink));
      const result = columnResult('condition');
      const entityName = columnResult('condition', 'entityname');
      expect(result().isValid).toBe(true);
      expect(entityName().isValid).toBe(true);

      first('link-entity').setAttribute(AttributeData.Link.Alias, 'other');
      expect(entityName().errors).toEqual(["No link-entity with alias or name 'c'."]);
      expect(result().isValid).toBe(true);

      first('link-entity').setAttribute(AttributeData.Link.Alias, 'c');
      expect(entityName().isValid).toBe(true);
      expect(result().isValid).toBe(true);
      flush();
    }));

    it('follows entityname being changed', fakeAsync(() => {
      parse(query(condition('entityname="c" attribute="fullname"'), contactLink));
      const result = columnResult('condition');
      const entityName = columnResult('condition', 'entityname');

      first('condition').setAttribute(AttributeData.Condition.Entity, 'zz');
      expect(entityName().isValid).toBe(false);
      expect(result().isValid).toBe(true);

      first('condition').setAttribute(AttributeData.Condition.Entity, 'c');
      expect(entityName().isValid).toBe(true);
      expect(result().isValid).toBe(true);

      first('condition').setAttribute(AttributeData.Condition.Attribute, 'revenue');
      expect(result().isValid).toBe(false);
      flush();
    }));

    it('follows the link-entity changing its entity', fakeAsync(() => {
      parse(query(condition('entityname="c" attribute="fullname"'), contactLink));
      const result = columnResult('condition');

      first('link-entity').setAttribute(AttributeData.Link.Entity, 'account');
      expect(result().isValid).toBe(false);

      first('link-entity').setAttribute(AttributeData.Link.Entity, 'contact');
      expect(result().isValid).toBe(true);
      flush();
    }));

    it('loads the columns again only when the entity it reads from changes', fakeAsync(() => {
      // The name check and the value format check of the condition each load them once (the loader caches the answer)
      parse(`<fetch><entity name="account">${condition('entityname="c" attribute="fullname"')}<link-entity name="contact" from="contactid" to="primarycontactid" alias="c"/></entity></fetch>`);
      const result = columnResult('condition');
      expect(result().isValid).toBe(true);
      const contactLoads = () => columnLoads.filter(entity => entity === 'contact').length;
      expect(contactLoads()).toBe(2);

      // Unrelated edits: the tree reports each of them
      first('condition').setAttribute(AttributeData.Condition.Value, 'y');
      first('entity').setAttribute(AttributeData.Entity.Alias, 'a');
      first('link-entity').setAttribute(AttributeData.Link.Alias, 'c');
      first('condition').setAttribute(AttributeData.Condition.Attribute, 'contactid');
      expect(contactLoads()).toBe(2);

      first('link-entity').setAttribute(AttributeData.Link.Alias, 'other');
      first('link-entity').setAttribute(AttributeData.Link.Alias, 'c');
      expect(contactLoads()).toBe(2);
      expect(result().isValid).toBe(true);
      flush();
    }));
  });

  describe('an order', () => {
    it('checks the column against the parent entity', fakeAsync(() => {
      parse(query('<order attribute="nme"/>'));
      const result = columnResult('order');
      expect(result().errors).toEqual(["'nme' is not a valid attribute."]);

      first('order').setAttribute(AttributeData.Order.Attribute, 'name');
      expect(result().isValid).toBe(true);
      flush();
    }));

    it('says that the entity could not be checked when the entity list does not load (PER-153)', fakeAsync(() => {
      entityListFails = true;
      parse(query('<order attribute="name"/>'));
      const result = columnResult('order');
      expect(result().errors).toEqual(['The entity of this column could not be checked']);
      flush();
    }));

    it('takes an empty column for valid: the order validator asks for it', fakeAsync(() => {
      parse(query('<order attribute=""/>'));
      const result = columnResult('order');
      expect(result().isValid).toBe(true);
      flush();
    }));

    it('checks the column against the link-entity that entityname names', fakeAsync(() => {
      parse(query('<order entityname="c" attribute="fullname"/>', contactLink));
      const result = columnResult('order');
      expect(result().isValid).toBe(true);

      first('order').setAttribute(AttributeData.Order.Attribute, 'revenue');
      expect(result().errors).toEqual(["'revenue' is not a valid attribute."]);
      flush();
    }));

    it('reports an entityname that no entity answers to on entityname', fakeAsync(() => {
      parse(query('<order entityname="zz" attribute="name"/>', contactLink));
      const entityName = columnResult('order', 'entityname');
      const column = columnResult('order');
      expect(entityName().errors).toEqual(["No link-entity with alias or name 'zz'."]);
      expect(column().isValid).toBe(true);
      flush();
    }));
  });
});
