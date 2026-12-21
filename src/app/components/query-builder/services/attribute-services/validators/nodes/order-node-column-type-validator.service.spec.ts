import { TestBed, fakeAsync, flush } from '@angular/core/testing';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { xml } from '@codemirror/lang-xml';
import { Subject, Subscription, defer, map, of, startWith, switchMap, throwError } from 'rxjs';
import { QueryNode } from '../../../../models/query-node';
import { AttributeEntityService } from '../../../entity-services/attribute-entity.service';
import { EntityEntityService } from '../../../entity-services/entity-entity.service';
import { NodeTreeService } from '../../../node-tree.service';
import { provideQueryBuilderTesting } from '../../../query-builder-test-providers';
import { ValidationResult } from '../../../validation.service';
import { XmlParseService } from '../../../xml-parsing-services/xml-parse.service';

const COLUMNS: { [entity: string]: { [column: string]: string } } = {
  account: { name: 'String', industrycode: 'Picklist', channels: 'MultiSelectPicklist' },
};

const MULTI_SELECT_ERROR = "Dataverse cannot sort by the multi-select choice column 'channels'.";

describe('OrderNodeColumnTypeValidatorService (PER-215)', () => {
  let nodeTree: NodeTreeService;
  let parseService: XmlParseService;
  let view: EditorView;
  let subscriptions: Subscription[];
  let hasActiveEnvironment: boolean;
  let loadFails: boolean;
  let changes$: Subject<void>;

  function resultOf(orderXml: string, aggregate = 'false'): ValidationResult {
    view?.destroy();
    view = new EditorView({
      state: EditorState.create({ doc: `<fetch aggregate="${aggregate}"><entity name="account"><attribute name="name"/>${orderXml}</entity></fetch>`, extensions: [xml()] })
    });
    expect(parseService.parseXmlManually(view).success).toBe(true);
    const order: QueryNode = [...nodeTree.getNodeTree().value].find(node => node.tagName === 'order')!;
    let result!: ValidationResult;
    subscriptions.push(order.validationResult$.subscribe(value => result = value));
    flush();
    return result;
  }

  const typeErrors = (result: ValidationResult) => result.errors.filter(message => message.startsWith('Dataverse cannot sort by'));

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

  it('rejects an order by a multi-select choice column and ties the error to the column', fakeAsync(() => {
    const result = resultOf('<order attribute="channels"/>');

    expect(typeErrors(result)).toEqual([MULTI_SELECT_ERROR]);
    expect(result.isValid).toBe(false);
    expect(result.targets?.[result.errors.indexOf(MULTI_SELECT_ERROR)]?.field).toBe('attribute');
  }));

  it('accepts an order by any other column', fakeAsync(() => {
    expect(resultOf('<order attribute="name"/>').isValid).toBe(true);
    expect(resultOf('<order attribute="industrycode" descending="true"/>').isValid).toBe(true);
  }));

  it('says nothing about a column that is not known, or an order without a column', fakeAsync(() => {
    expect(typeErrors(resultOf('<order attribute="nocolumn"/>'))).toEqual([]);
    expect(typeErrors(resultOf('<order/>'))).toEqual([]);
  }));

  it('says nothing in an aggregate query, which sorts by an alias', fakeAsync(() => {
    expect(typeErrors(resultOf('<order attribute="channels"/>', 'true'))).toEqual([]);
  }));

  it('says nothing without an environment, or when the columns do not load', fakeAsync(() => {
    hasActiveEnvironment = false;
    expect(typeErrors(resultOf('<order attribute="channels"/>'))).toEqual([]);

    hasActiveEnvironment = true;
    loadFails = true;
    expect(typeErrors(resultOf('<order attribute="channels"/>'))).toEqual([]);
  }));
});
