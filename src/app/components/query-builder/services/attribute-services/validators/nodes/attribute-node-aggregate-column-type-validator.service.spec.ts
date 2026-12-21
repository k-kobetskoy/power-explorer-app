import { TestBed, fakeAsync, flush } from '@angular/core/testing';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { xml } from '@codemirror/lang-xml';
import { Subject, Subscription, defer, map, of, startWith, switchMap, throwError } from 'rxjs';
import { DATE_GROUPING_REQUIRED } from '../../../../models/constants/aggregate-column-types';
import { QueryNode } from '../../../../models/query-node';
import { AttributeEntityService } from '../../../entity-services/attribute-entity.service';
import { EntityEntityService } from '../../../entity-services/entity-entity.service';
import { NodeTreeService } from '../../../node-tree.service';
import { provideQueryBuilderTesting } from '../../../query-builder-test-providers';
import { ValidationResult } from '../../../validation.service';
import { XmlParseService } from '../../../xml-parsing-services/xml-parse.service';

const COLUMNS: { [entity: string]: { [column: string]: string } } = {
  account: { name: 'String', revenue: 'Money', createdon: 'DateTime', industrycode: 'Picklist', channels: 'MultiSelectPicklist', primarycontactid: 'Lookup', donotemail: 'Boolean' },
};

describe('AttributeNodeAggregateColumnTypeValidatorService', () => {
  let nodeTree: NodeTreeService;
  let parseService: XmlParseService;
  let view: EditorView;
  let subscriptions: Subscription[];
  let hasActiveEnvironment: boolean;
  let loadFails: boolean;
  let changes$: Subject<void>;

  function resultOf(attributeXml: string, aggregate = 'true'): ValidationResult {
    view?.destroy();
    view = new EditorView({
      state: EditorState.create({ doc: `<fetch aggregate="${aggregate}"><entity name="account">${attributeXml}</entity></fetch>`, extensions: [xml()] })
    });
    expect(parseService.parseXmlManually(view).success).toBeTrue();
    const attribute: QueryNode = [...nodeTree.getNodeTree().value].find(node => node.tagName === 'attribute');
    let result: ValidationResult;
    subscriptions.push(attribute.validationResult$.subscribe(value => result = value));
    flush();
    return result;
  }

  const typeErrors = (result: ValidationResult) => result.errors.filter(message => message.includes('works only on') || message === DATE_GROUPING_REQUIRED || message.startsWith('Dataverse cannot group by'));

  beforeEach(() => {
    hasActiveEnvironment = true;
    loadFails = false;
    subscriptions = [];
    changes$ = new Subject<void>();
    const attributeService = {
      changes$,
      get hasActiveEnvironment() { return hasActiveEnvironment; },
      getAttributes: (entity: string) => changes$.pipe(startWith(undefined), switchMap(() => defer(() => loadFails
        ? throwError(() => new Error('offline'))
        : of(Object.entries(COLUMNS[entity] ?? {}).map(([logicalName, attributeType]) => ({ logicalName, attributeType })))))),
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

  it('rejects Sum and Average on a column that is not a number, and names the function and the column', fakeAsync(() => {
    expect(typeErrors(resultOf('<attribute name="name" alias="s" aggregate="sum" />'))).toEqual([`Sum works only on number columns, and 'name' is not one.`]);
    expect(typeErrors(resultOf('<attribute name="createdon" alias="s" aggregate="avg" />'))).toEqual([`Average works only on number columns, and 'createdon' is not one.`]);
  }));

  it('ties the error to the Use as field', fakeAsync(() => {
    expect(resultOf('<attribute name="name" alias="s" aggregate="sum" />').targets).toEqual([{ field: 'aggregate' }]);
  }));

  it('accepts Sum and Average on a number', fakeAsync(() => {
    expect(resultOf('<attribute name="revenue" alias="s" aggregate="sum" />').isValid).toBeTrue();
    expect(resultOf('<attribute name="revenue" alias="s" aggregate="avg" />').isValid).toBeTrue();
  }));

  it('rejects Minimum and Maximum on text, choice, lookup and yes/no, accepts them on numbers and dates', fakeAsync(() => {
    for (const column of ['name', 'industrycode', 'primarycontactid', 'donotemail']) {
      expect(typeErrors(resultOf(`<attribute name="${column}" alias="m" aggregate="min" />`)))
        .withContext(column).toEqual([`Minimum works only on number and date columns, and '${column}' is not one.`]);
    }
    expect(resultOf('<attribute name="revenue" alias="m" aggregate="max" />').isValid).toBeTrue();
    expect(resultOf('<attribute name="createdon" alias="m" aggregate="min" />').isValid).toBeTrue();
  }));

  it('accepts a count on any column', fakeAsync(() => {
    for (const fn of ['count', 'countcolumn']) {
      expect(resultOf(`<attribute name="name" alias="c" aggregate="${fn}" />`).isValid).withContext(fn).toBeTrue();
    }
  }));

  it('asks for a date grouping on Group by of a date column, after the user leaves the field', fakeAsync(() => {
    const result = resultOf('<attribute name="createdon" alias="d" groupby="true" />');

    expect(typeErrors(result)).toEqual([DATE_GROUPING_REQUIRED]);
    expect(result.targets).toEqual([{ field: 'dategrouping', afterLeave: true }]);
  }));

  it('takes a date grouping, and Group by of other columns, as they are', fakeAsync(() => {
    expect(resultOf('<attribute name="createdon" alias="d" groupby="true" dategrouping="month" />').isValid).toBeTrue();
    expect(resultOf('<attribute name="name" alias="d" groupby="true" />').isValid).toBeTrue();
    expect(resultOf('<attribute name="industrycode" alias="d" groupby="true" />').isValid).toBeTrue();
  }));

  it('rejects Group by of a multi-select choice column, which Dataverse cannot group by, and ties the error to Group by (PER-215)', fakeAsync(() => {
    const result = resultOf('<attribute name="channels" alias="c" groupby="true" />');

    expect(typeErrors(result)).toEqual(["Dataverse cannot group by the multi-select choice column 'channels'."]);
    expect(result.targets?.map(target => target.field)).toEqual(['groupby']);
    expect(resultOf('<attribute name="channels" alias="c" aggregate="count" />').isValid).toBeTrue();
  }));

  it('says nothing in a query without Aggregate', fakeAsync(() => {
    expect(typeErrors(resultOf('<attribute name="name" aggregate="sum" />', 'false'))).toEqual([]);
  }));

  it('says nothing about a column that is not known, or without an environment, or when the columns do not load', fakeAsync(() => {
    expect(resultOf('<attribute name="nocolumn" alias="s" aggregate="sum" />').errors.filter(message => message.startsWith('Sum'))).toEqual([]);

    hasActiveEnvironment = false;
    expect(resultOf('<attribute name="name" alias="s" aggregate="sum" />').errors.filter(message => message.startsWith('Sum'))).toEqual([]);

    hasActiveEnvironment = true;
    loadFails = true;
    expect(resultOf('<attribute name="name" alias="s" aggregate="sum" />').errors.filter(message => message.startsWith('Sum'))).toEqual([]);
  }));
});
