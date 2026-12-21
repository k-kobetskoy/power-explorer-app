import { TestBed, fakeAsync, flush } from '@angular/core/testing';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { xml } from '@codemirror/lang-xml';
import { Observable, Subject, Subscription, defer, map, of, startWith, throwError } from 'rxjs';
import { AttributeData } from '../../../../models/constants/attribute-data';
import { QueryNode } from '../../../../models/query-node';
import { AttributeEntityService } from '../../../entity-services/attribute-entity.service';
import { EntityEntityService } from '../../../entity-services/entity-entity.service';
import { NodeTreeService } from '../../../node-tree.service';
import { provideQueryBuilderTesting } from '../../../query-builder-test-providers';
import { ValidationResult } from '../../../validation.service';
import { XmlParseService } from '../../../xml-parsing-services/xml-parse.service';

const COLUMNS: { [entity: string]: { [column: string]: string } } = {
  account: { name: 'String', accountnumber: 'String', revenue: 'Money', numberofemployees: 'Integer' },
  contact: { fullname: 'String', annualincome: 'Money' },
};

describe('ConditionNodeColumnComparisonValidatorService (PER-173)', () => {
  let nodeTree: NodeTreeService;
  let parseService: XmlParseService;
  let view: EditorView;
  let subscriptions: Subscription[];
  let hasActiveEnvironment: boolean;
  let contactLoads: boolean;
  let changes$: Subject<void>;

  function parse(text: string): void {
    view?.destroy();
    view = new EditorView({ state: EditorState.create({ doc: text, extensions: [xml()] }) });
    expect(parseService.parseXmlManually(view).success).toBeTrue();
  }

  const first = (tagName: string): QueryNode => [...nodeTree.getNodeTree().value].find(node => node.tagName === tagName);

  function conditionResult(): () => ValidationResult {
    let result: ValidationResult;
    const stream: Observable<ValidationResult> = first('condition').validationResult$;
    subscriptions.push(stream.subscribe(value => result = value));
    return () => result;
  }

  const valueOfErrors = (result: ValidationResult): string[] =>
    result.errors.filter((_, index) => result.targets?.[index]?.field === 'valueof');

  const query = (condition: string, alias = ' alias="pc"') =>
    `<fetch><entity name="account"><attribute name="name"/><filter>${condition}</filter>`
    + `<link-entity name="contact" from="contactid" to="primarycontactid"${alias}><attribute name="fullname"/></link-entity></entity></fetch>`;

  const compare = (valueOf: string, operator = 'eq', column = 'name') =>
    `<condition attribute="${column}" operator="${operator}" valueof="${valueOf}"/>`;

  beforeEach(() => {
    hasActiveEnvironment = true;
    contactLoads = true;
    subscriptions = [];
    changes$ = new Subject<void>();
    const attributeService = {
      changes$,
      get hasActiveEnvironment() { return hasActiveEnvironment; },
      getAttributes: (entity: string) => defer(() => entity === 'contact' && !contactLoads
        ? throwError(() => new Error('offline'))
        : changes$.pipe(startWith(undefined), map(() =>
          Object.entries(COLUMNS[entity] ?? {}).map(([logicalName, attributeType]) => ({ logicalName, attributeType }))))),
      getHierarchyKeys: () => of([]),
      getJoinAttributes: () => of([]),
    };
    const entityService = {
      changes$,
      get hasActiveEnvironment() { return hasActiveEnvironment; },
      getEntities: () => changes$.pipe(startWith(undefined), map(() => Object.keys(COLUMNS).map(logicalName => ({ logicalName })))),
    };
    TestBed.configureTestingModule({
      providers: [
        ...provideQueryBuilderTesting(),
        { provide: AttributeEntityService, useValue: attributeService },
        { provide: EntityEntityService, useValue: entityService },
      ]
    });
    nodeTree = TestBed.inject(NodeTreeService);
    parseService = TestBed.inject(XmlParseService);
  });

  afterEach(() => {
    subscriptions.forEach(subscription => subscription.unsubscribe());
    view?.destroy();
  });

  it('accepts a column of the same table and type, and a column of a link-entity through its alias', fakeAsync(() => {
    parse(query(compare('accountnumber')));
    const own = conditionResult();
    flush();
    expect(valueOfErrors(own())).toEqual([]);

    parse(query(compare('pc.fullname')));
    const linked = conditionResult();
    flush();
    expect(valueOfErrors(linked())).toEqual([]);
  }));

  it('says nothing about a condition without valueof', fakeAsync(() => {
    parse(query('<condition attribute="name" operator="like" value="a%"/>'));
    const result = conditionResult();
    flush();

    expect(valueOfErrors(result())).toEqual([]);
  }));

  it('marks an operator that cannot compare columns, whatever the column', fakeAsync(() => {
    parse(query(compare('pc.fullname', 'like')));
    const result = conditionResult();
    flush();

    expect(valueOfErrors(result())).toEqual([
      'Only Equal, Not Equal, Greater Than, Greater Equal, Less Than and Less Equal can compare with a column. Change the operator, or clear the column to type a value.'
    ]);
  }));

  it('leaves an operator without a value to the warning of the query', fakeAsync(() => {
    parse(query(compare('pc.fullname', 'null')));
    const result = conditionResult();
    flush();

    expect(valueOfErrors(result())).toEqual([]);
  }));

  it('leaves an empty valueof to the required parts, which ask for a column', fakeAsync(() => {
    parse(query(compare('')));
    const result = conditionResult();
    flush();

    expect(valueOfErrors(result())).toEqual([`Operator 'eq' needs a column to compare with.`]);
  }));

  it('marks an alias that no link-entity has', fakeAsync(() => {
    parse(query(compare('px.fullname')));
    const result = conditionResult();
    flush();

    expect(valueOfErrors(result())).toEqual([`No link-entity with alias 'px'.`]);
  }));

  it('tells that a link-entity without an alias cannot be named', fakeAsync(() => {
    parse(query(compare('contact.fullname'), ''));
    const result = conditionResult();
    flush();

    expect(valueOfErrors(result())).toEqual([
      `No link-entity with alias 'contact'. Give the link-entity an alias to compare with its columns.`
    ]);
  }));

  it('names the main entity with its table name', fakeAsync(() => {
    parse(query(compare('account.accountnumber')));
    const result = conditionResult();
    flush();

    expect(valueOfErrors(result())).toEqual([]);
  }));

  describe('inside a link-entity', () => {
    const inside = (valueOf: string) =>
      '<fetch><entity name="account"><attribute name="name"/>'
      + '<link-entity name="contact" from="contactid" to="primarycontactid" alias="pc"><attribute name="fullname"/>'
      + `<filter><condition attribute="fullname" operator="eq" valueof="${valueOf}"/></filter></link-entity>`
      + '<link-entity name="account" from="accountid" to="parentaccountid" alias="pa"><attribute name="name"/></link-entity></entity></fetch>';

    it('sees its own alias and the main entity', fakeAsync(() => {
      for (const valueOf of ['pc.fullname', 'fullname', 'account.name']) {
        parse(inside(valueOf));
        const result = conditionResult();
        flush();
        expect(valueOfErrors(result())).withContext(valueOf).toEqual([]);
      }
    }));

    it('does not find a link-entity beside it', fakeAsync(() => {
      parse(inside('pa.name'));
      const result = conditionResult();
      flush();

      expect(valueOfErrors(result())).toEqual([
        `'pa' cannot be reached from inside this link-entity. Use the alias of a link-entity around it, or the name of the main entity.`
      ]);
    }));
  });

  it('marks a column that the table does not have', fakeAsync(() => {
    parse(query(compare('xyz')));
    const own = conditionResult();
    flush();
    expect(valueOfErrors(own())).toEqual([`'xyz' is not a column of account.`]);

    parse(query(compare('pc.fulname')));
    const linked = conditionResult();
    flush();
    expect(valueOfErrors(linked())).toEqual([`'fulname' is not a column of contact (pc).`]);
  }));

  it('marks a column of another type', fakeAsync(() => {
    parse(query(compare('pc.annualincome')));
    const result = conditionResult();
    flush();

    expect(valueOfErrors(result())).toEqual([
      `'pc.annualincome' is a Money column, 'name' is a String column. Compare columns of the same type.`
    ]);
  }));

  it('checks again when the alias of the link-entity is added', fakeAsync(() => {
    parse(query(compare('pc.fullname'), ''));
    const result = conditionResult();
    flush();
    expect(valueOfErrors(result())).toEqual([`No link-entity with alias 'pc'.`]);

    first('link-entity').setAttribute(AttributeData.Link.Alias, 'pc');
    flush();

    expect(valueOfErrors(result())).toEqual([]);
  }));

  it('says nothing without an environment, for an unknown column of the condition, or for a table that does not load', fakeAsync(() => {
    hasActiveEnvironment = false;
    parse(query(compare('xyz')));
    const offline = conditionResult();
    flush();
    expect(valueOfErrors(offline())).toEqual([]);

    hasActiveEnvironment = true;
    parse(query(compare('xyz', 'eq', 'zzz')));
    const unknownColumn = conditionResult();
    flush();
    expect(valueOfErrors(unknownColumn())).toEqual([]);

    contactLoads = false;
    parse(query(compare('pc.annualincome')));
    const notLoaded = conditionResult();
    flush();
    expect(valueOfErrors(notLoaded())).toEqual([]);
  }));

  it('asks again after a table that did not load is reloaded', fakeAsync(() => {
    contactLoads = false;
    parse(query(compare('pc.annualincome')));
    const result = conditionResult();
    flush();
    expect(valueOfErrors(result())).toEqual([]);

    contactLoads = true;
    changes$.next();
    flush();

    expect(valueOfErrors(result()).length).toBe(1);
  }));
});
