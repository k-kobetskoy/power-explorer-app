import { TestBed, fakeAsync, flush } from '@angular/core/testing';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { xml } from '@codemirror/lang-xml';
import { Observable, Subject, Subscription, map, of, startWith, switchMap } from 'rxjs';
import { AttributeData } from '../../../../models/constants/attribute-data';
import { QueryNode } from '../../../../models/query-node';
import { AttributeEntityService } from '../../../entity-services/attribute-entity.service';
import { EntityEntityService } from '../../../entity-services/entity-entity.service';
import { NodeTreeService } from '../../../node-tree.service';
import { provideQueryBuilderTesting } from '../../../query-builder-test-providers';
import { ValidationResult } from '../../../validation.service';
import { XmlParseService } from '../../../xml-parsing-services/xml-parse.service';

const COLUMNS: { [entity: string]: { [column: string]: string } } = {
  account: { accountid: 'Uniqueidentifier', processid: 'Uniqueidentifier', parentaccountid: 'Lookup', parentcustomerid: 'Customer', ownerid: 'Owner', name: 'String' },
  contact: { contactid: 'Uniqueidentifier', fullname: 'String' },
};

// Only account has a hierarchical relationship, on its primary key
const HIERARCHY_KEYS: { [entity: string]: string[] } = { account: ['accountid'], contact: [] };

describe('ConditionNodeHierarchyOperatorValidatorService (PER-208, PER-202)', () => {
  let nodeTree: NodeTreeService;
  let parseService: XmlParseService;
  let view: EditorView;
  let subscriptions: Subscription[];
  let hasActiveEnvironment: boolean;
  let hierarchyKeysKnown: boolean;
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

  const operatorErrors = (result: ValidationResult): string[] =>
    result.errors.filter((_, index) => result.targets?.[index]?.field === 'operator');

  const query = (attribute: string, operator: string, entityName = '') =>
    `<fetch><entity name="account"><attribute name="name"/><filter><condition${entityName ? ` entityname="${entityName}"` : ''} attribute="${attribute}" operator="${operator}" value="00000000-0000-0000-0000-000000000001"/></filter>`
    + `<link-entity name="contact" from="contactid" to="primarycontactid" alias="c"><attribute name="fullname"/></link-entity></entity></fetch>`;

  beforeEach(() => {
    hasActiveEnvironment = true;
    hierarchyKeysKnown = true;
    subscriptions = [];
    changes$ = new Subject<void>();
    const attributeService = {
      changes$,
      get hasActiveEnvironment() { return hasActiveEnvironment; },
      getAttributes: (entity: string) => changes$.pipe(startWith(undefined), map(() =>
        Object.entries(COLUMNS[entity] ?? {}).map(([logicalName, attributeType]) => ({ logicalName, attributeType })))),
      getHierarchyKeys: (entity: string) => changes$.pipe(startWith(undefined), switchMap(() =>
        of(hierarchyKeysKnown ? HIERARCHY_KEYS[entity] : undefined))),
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

  it('accepts every hierarchy operator on the primary key of a table with a hierarchy', fakeAsync(() => {
    for (const operator of ['under', 'above', 'eq-or-under', 'eq-or-above', 'not-under']) {
      parse(query('accountid', operator));
      expect(operatorErrors(conditionResult()())).withContext(operator).toEqual([]);
    }
    flush();
  }));

  it('flags every hierarchy operator on an id that is not the key of the table', fakeAsync(() => {
    for (const operator of ['under', 'above', 'eq-or-under', 'eq-or-above', 'not-under']) {
      parse(query('processid', operator));
      const result = conditionResult()();
      expect(result.isValid).withContext(operator).toBeFalse();
      expect(operatorErrors(result)).withContext(operator)
        .toEqual([`Operator '${operator}' works only on the primary key of a table with a hierarchy. 'processid' is not one.`]);
    }
    flush();
  }));

  it('flags a lookup, a customer, an owner and a string, whatever the hierarchy of the table', fakeAsync(() => {
    for (const column of ['parentaccountid', 'parentcustomerid', 'ownerid', 'name']) {
      parse(query(column, 'under'));
      expect(operatorErrors(conditionResult()()).length).withContext(column).toBe(1);
    }
    flush();
  }));

  it('flags the key of a table without a hierarchy, in the entity that entityname names', fakeAsync(() => {
    parse(query('contactid', 'under', 'c'));
    expect(operatorErrors(conditionResult()()).length).toBe(1);

    // Without entityname the column is looked for in account, which has no such column
    parse(query('contactid', 'under'));
    expect(operatorErrors(conditionResult()())).toEqual([]);
    flush();
  }));

  it('does not touch an operator that is not a hierarchy operator', fakeAsync(() => {
    parse(query('processid', 'eq'));
    expect(conditionResult()().isValid).toBeTrue();
    flush();
  }));

  it('has no error while the hierarchy of the table is not known, for an id; a lookup is wrong without it', fakeAsync(() => {
    hierarchyKeysKnown = false;
    parse(query('processid', 'under'));
    expect(operatorErrors(conditionResult()())).toEqual([]);

    parse(query('parentaccountid', 'under'));
    expect(operatorErrors(conditionResult()()).length).toBe(1);
    flush();
  }));

  it('has no error without an active environment, for an unknown column, or for an unknown entity', fakeAsync(() => {
    hasActiveEnvironment = false;
    parse(query('processid', 'under'));
    expect(conditionResult()().isValid).toBeTrue();

    hasActiveEnvironment = true;
    parse(query('no_such_column', 'under'));
    expect(operatorErrors(conditionResult()())).toEqual([]);

    parse(query('processid', 'under', 'missing'));
    expect(operatorErrors(conditionResult()())).toEqual([]);
    flush();
  }));

  it('follows the operator and the column being changed', fakeAsync(() => {
    parse(query('processid', 'eq'));
    const result = conditionResult();
    expect(operatorErrors(result())).toEqual([]);

    first('condition').setAttribute(AttributeData.Condition.Operator, 'under');
    expect(operatorErrors(result()).length).toBe(1);

    first('condition').setAttribute(AttributeData.Condition.Attribute, 'accountid');
    expect(operatorErrors(result())).toEqual([]);
    flush();
  }));
});
