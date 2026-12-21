import { TestBed, fakeAsync, flush } from '@angular/core/testing';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { xml } from '@codemirror/lang-xml';
import { Observable, Subject, Subscription, defer, map, of, startWith, switchMap, throwError } from 'rxjs';
import { AttributeData } from '../../../../models/constants/attribute-data';
import { VALUES_FIELD } from '../../../../models/node-errors';
import { QueryNode } from '../../../../models/query-node';
import { AttributeEntityService } from '../../../entity-services/attribute-entity.service';
import { EntityEntityService } from '../../../entity-services/entity-entity.service';
import { NodeTreeService } from '../../../node-tree.service';
import { MultiValueNodesService } from '../../../multi-value-nodes.service';
import { provideQueryBuilderTesting } from '../../../query-builder-test-providers';
import { ValidationResult } from '../../../validation.service';
import { XmlParseService } from '../../../xml-parsing-services/xml-parse.service';

const COLUMNS: { [entity: string]: { [column: string]: string } } = {
  account: { accountid: 'Uniqueidentifier', name: 'String', numberofemployees: 'Integer', revenue: 'Money', donotemail: 'Boolean', createdon: 'DateTime', ownerid: 'Owner', statecode: 'State' },
  contact: { contactid: 'Uniqueidentifier', fullname: 'String', numberofchildren: 'Integer' },
};

describe('ConditionNodeValueFormatValidatorService', () => {
  let nodeTree: NodeTreeService;
  let parseService: XmlParseService;
  let view: EditorView;
  let subscriptions: Subscription[];
  let columnLoads: string[];
  let hasActiveEnvironment: boolean;
  let loadFails: boolean;
  let changes$: Subject<void>;

  function parse(text: string): void {
    view?.destroy();
    view = new EditorView({ state: EditorState.create({ doc: text, extensions: [xml()] }) });
    expect(parseService.parseXmlManually(view).success).toBeTrue();
  }

  const first = (tagName: string): QueryNode => [...nodeTree.getNodeTree().value].find(node => node.tagName === tagName);

  /** The last result of the node validators of the first condition. */
  function conditionResult(): () => ValidationResult {
    let result: ValidationResult;
    const stream: Observable<ValidationResult> = first('condition').validationResult$;
    subscriptions.push(stream.subscribe(value => result = value));
    return () => result;
  }

  // The required parts of the condition ("needs a value", "takes one value") are tied to the same fields: they are not what is tested here
  const isFormatError = (result: ValidationResult, index: number): boolean =>
    ['value', VALUES_FIELD].includes(result.targets?.[index]?.field)
    && !result.errors[index].includes(' needs ') && !result.errors[index].includes(' takes one value ');
  const formatErrors = (result: ValidationResult): string[] => result.errors.filter((_, index) => isFormatError(result, index));
  const formatTargets = (result: ValidationResult): string[] =>
    result.targets.filter((_, index) => isFormatError(result, index)).map(target => target.field);

  const query = (inner: string, link = '') =>
    `<fetch><entity name="account"><attribute name="name"/>${inner}${link}</entity></fetch>`;
  const condition = (attribute: string, operator: string, value?: string) =>
    `<filter><condition attribute="${attribute}" operator="${operator}"${value === undefined ? '' : ` value="${value}"`}/></filter>`;
  const manyValues = (attribute: string, operator: string, ...values: string[]) =>
    `<filter><condition attribute="${attribute}" operator="${operator}">${values.map(value => `<value>${value}</value>`).join('')}</condition></filter>`;
  const contactLink = '<link-entity name="contact" from="contactid" to="primarycontactid" alias="c"><attribute name="fullname"/></link-entity>';

  beforeEach(() => {
    columnLoads = [];
    hasActiveEnvironment = true;
    loadFails = false;
    subscriptions = [];
    changes$ = new Subject<void>();
    const attributeService = {
      changes$,
      get hasActiveEnvironment() { return hasActiveEnvironment; },
      getAttributes: (entity: string) => {
        columnLoads.push(entity);
        // Like the real stream: it follows the changes of the metadata and ends with the error of a load that failed
        return changes$.pipe(startWith(undefined), switchMap(() => defer(() => loadFails
          ? throwError(() => new Error('offline'))
          : of(Object.entries(COLUMNS[entity] ?? {}).map(([logicalName, attributeType]) => ({ logicalName, attributeType }))))));
      },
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

  describe('a condition with one value', () => {
    it('names the value that is not a whole number and ties the error to the value field', fakeAsync(() => {
      parse(query(condition('numberofemployees', 'eq', '1,5')));
      const result = conditionResult();

      expect(result().isValid).toBeFalse();
      expect(formatErrors(result())).toEqual([`'1,5' is not a whole number.`]);
      expect(formatTargets(result())).toEqual(['value']);
      flush();
    }));

    it('accepts a value of the format of the column', fakeAsync(() => {
      parse(query(condition('numberofemployees', 'eq', '15')));
      const result = conditionResult();

      expect(result().isValid).toBeTrue();
      flush();
    }));

    it('checks a value by the type of its column: money, Boolean, GUID, state, date', fakeAsync(() => {
      const cases: [string, string, string, string[]][] = [
        ['revenue', 'eq', '1,5', [`'1,5' is not a number.`]],
        ['revenue', 'eq', '1.5', []],
        ['donotemail', 'eq', '2', [`'2' is not a Boolean, use 1, 0, true or false.`]],
        ['donotemail', 'eq', 'true', []],
        ['accountid', 'eq', '00000000-0000', [`'00000000-0000' is not a valid GUID.`]],
        ['ownerid', 'eq', 'abc', [`'abc' is not a valid GUID.`]],
        ['statecode', 'eq', 'abc', [`'abc' is not the number of an option.`]],
        ['createdon', 'eq', 'abc', [`'abc' is not a valid date.`]],
        ['createdon', 'on', '2026-01-05T10:00', []],
        ['name', 'eq', '1,5', []],
      ];
      for (const [column, operator, value, expected] of cases) {
        parse(query(condition(column, operator, value)));
        const result = conditionResult();
        expect(formatErrors(result())).withContext(`${column} ${operator} ${value}`).toEqual(expected);
      }
      flush();
    }));

    it('checks the value of an operator that fixes its kind: a count, a fiscal year', fakeAsync(() => {
      parse(query(condition('createdon', 'last-x-days', '0')));
      expect(formatErrors(conditionResult()())).toEqual([`'0' is not a whole number of 1 or more.`]);

      parse(query(condition('createdon', 'in-fiscal-year', '1')));
      expect(formatErrors(conditionResult()())).toEqual([`'1' is not a valid fiscal year.`]);
      flush();
    }));

    it('follows the value being fixed, the operator and the column being changed, without a reload', fakeAsync(() => {
      parse(query(condition('numberofemployees', 'eq', 'abc')));
      const result = conditionResult();
      expect(formatErrors(result())).toEqual([`'abc' is not a whole number.`]);
      const loads = columnLoads.length;

      first('condition').setAttribute(AttributeData.Condition.Value, '7');
      expect(formatErrors(result())).toEqual([]);

      first('condition').setAttribute(AttributeData.Condition.Operator, 'last-x-days');
      expect(formatErrors(result())).toEqual([]);
      first('condition').setAttribute(AttributeData.Condition.Attribute, 'createdon');
      first('condition').setAttribute(AttributeData.Condition.Value, '0');
      expect(formatErrors(result())).toEqual([`'0' is not a whole number of 1 or more.`]);

      first('condition').setAttribute(AttributeData.Condition.Attribute, 'name');
      first('condition').setAttribute(AttributeData.Condition.Operator, 'eq');
      expect(formatErrors(result())).toEqual([]);
      expect(columnLoads.length).toBe(loads);
      flush();
    }));

    it('trims the value before it checks it', fakeAsync(() => {
      parse(query(condition('numberofemployees', 'eq', ' 15 ')));
      expect(conditionResult()().isValid).toBeTrue();
      flush();
    }));
  });

  describe('a condition with several values', () => {
    it('names each value that is wrong and ties the errors to the values field of the condition', fakeAsync(() => {
      parse(query(manyValues('numberofemployees', 'in', '1', 'abc', '2', '1.5')));
      const result = conditionResult();

      expect(formatErrors(result())).toEqual([`'abc' is not a whole number.`, `'1.5' is not a whole number.`]);
      expect(formatTargets(result())).toEqual([VALUES_FIELD, VALUES_FIELD]);
      flush();
    }));

    it('checks the two values of between', fakeAsync(() => {
      parse(query(manyValues('createdon', 'between', '2026-01-05', 'abc')));
      expect(formatErrors(conditionResult()())).toEqual([`'abc' is not a valid date.`]);
      flush();
    }));

    it('follows a value node being edited, added and removed', fakeAsync(() => {
      parse(query(manyValues('numberofemployees', 'in', '1', '2')));
      const result = conditionResult();
      expect(formatErrors(result())).toEqual([]);

      const valueNodes = TestBed.inject(MultiValueNodesService).getValueNodes(first('condition'));
      valueNodes[1].setAttribute(AttributeData.Value.InnerText, 'x');
      expect(formatErrors(result())).toEqual([`'x' is not a whole number.`]);

      nodeTree.addValueNode(first('condition'), 'y');
      expect(formatErrors(result())).toEqual([`'x' is not a whole number.`, `'y' is not a whole number.`]);

      nodeTree.removeNode(valueNodes[1]);
      expect(formatErrors(result())).toEqual([`'y' is not a whole number.`]);
      flush();
    }));

    it('does not check the value attribute of an operator with several values, nor a <value> under one value', fakeAsync(() => {
      parse(query(`<filter><condition attribute="numberofemployees" operator="in" value="abc"><value>1</value></condition></filter>`));
      expect(formatErrors(conditionResult()())).toEqual([]);

      parse(query(`<filter><condition attribute="numberofemployees" operator="eq" value="1"><value>abc</value></condition></filter>`));
      expect(formatErrors(conditionResult()())).toEqual([]);
      flush();
    }));

    it('follows the operator changing from one that takes several values to one that takes one', fakeAsync(() => {
      parse(query(manyValues('numberofemployees', 'in', 'abc')));
      const result = conditionResult();
      expect(formatErrors(result())).toEqual([`'abc' is not a whole number.`]);

      first('condition').setAttribute(AttributeData.Condition.Operator, 'eq');
      expect(formatErrors(result())).toEqual([]);
      flush();
    }));
  });

  describe('where it takes the column from', () => {
    it('follows entityname to the link-entity and checks against its column', fakeAsync(() => {
      parse(query(`<filter><condition entityname="c" attribute="numberofchildren" operator="eq" value="abc"/></filter>`, contactLink));
      const result = conditionResult();
      expect(formatErrors(result())).toEqual([`'abc' is not a whole number.`]);

      first('condition').setAttribute(AttributeData.Condition.Entity, '');
      first('condition').setAttribute(AttributeData.Condition.Attribute, 'name');
      expect(formatErrors(result())).toEqual([]);
      flush();
    }));

    it('follows a change of the entity', fakeAsync(() => {
      parse(query(condition('numberofchildren', 'eq', 'abc')));
      const result = conditionResult();
      expect(formatErrors(result())).toEqual([]);

      first('entity').setAttribute(AttributeData.Entity.Name, 'contact');
      expect(formatErrors(result())).toEqual([`'abc' is not a whole number.`]);
      flush();
    }));
  });

  describe('when there is nothing to say', () => {
    const noFormatError = (xmlText: string) => {
      parse(xmlText);
      const result = conditionResult();
      expect(formatErrors(result())).toEqual([]);
    };

    it('says nothing about an empty value: the required parts ask for it', fakeAsync(() => {
      noFormatError(query(condition('numberofemployees', 'eq', '')));
      noFormatError(query(condition('numberofemployees', 'eq', '   ')));
      noFormatError(query(manyValues('numberofemployees', 'in', '', '')));
      flush();
    }));

    it('says nothing about a column that is not there or is not named', fakeAsync(() => {
      noFormatError(query(condition('numberofemploys', 'eq', 'abc')));
      noFormatError(query(condition('', 'eq', 'abc')));
      flush();
    }));

    it('says nothing about an entityname that nothing answers to, or an entity that is not valid', fakeAsync(() => {
      noFormatError(query(`<filter><condition entityname="zz" attribute="numberofemployees" operator="eq" value="abc"/></filter>`));
      noFormatError(query(condition('numberofemployees', 'eq', 'abc')).replace('name="account"', 'name="accont"'));
      flush();
    }));

    it('says nothing about a comparison with another column', fakeAsync(() => {
      noFormatError(query(`<filter><condition attribute="numberofemployees" operator="eq" value="abc" valueof="revenue"/></filter>`));
      flush();
    }));

    it('says nothing when there is no environment', fakeAsync(() => {
      hasActiveEnvironment = false;
      noFormatError(query(condition('numberofemployees', 'eq', 'abc')));
      flush();
    }));

    it('says nothing while the columns do not load, and checks when they do', fakeAsync(() => {
      loadFails = true;
      parse(query(condition('numberofemployees', 'eq', 'abc')));
      const result = conditionResult();
      expect(formatErrors(result())).toEqual([]);

      loadFails = false;
      changes$.next();
      expect(formatErrors(result())).toEqual([`'abc' is not a whole number.`]);
      flush();
    }));

    it('says nothing for an operator the form does not offer for the type of the column', fakeAsync(() => {
      noFormatError(query(condition('numberofemployees', 'like', 'abc')));
      noFormatError(query(condition('numberofemployees', 'neq', 'abc')));
      noFormatError(query(condition('createdon', 'not-on', 'abc')));
      noFormatError(query(condition('numberofemployees', 'last-x-days', 'abc')));
      noFormatError(query(condition('numberofemployees', 'zz', 'abc')));
      flush();
    }));

    it('says nothing for an operator without a value, whatever is left in the value', fakeAsync(() => {
      noFormatError(query(condition('numberofemployees', 'null', 'abc')));
      flush();
    }));
  });

  describe('as part of the validation of the query', () => {
    it('blocks the query and shows on the tree row, and Skip validation is the way around it', fakeAsync(() => {
      parse(query(condition('numberofemployees', 'eq', 'abc')));
      let treeResult: ValidationResult;
      subscriptions.push(nodeTree.validationResult$.subscribe(result => treeResult = result));

      expect(treeResult.isValid).toBeFalse();
      expect(treeResult.errors).toContain(`'abc' is not a whole number.`);

      first('condition').setAttribute(AttributeData.Condition.Value, '3');
      expect(treeResult.isValid).toBeTrue();
      flush();
    }));
  });
});
