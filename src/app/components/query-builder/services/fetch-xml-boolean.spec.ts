import { TestBed } from '@angular/core/testing';
import { Observable } from 'rxjs';
import { isFetchXmlBoolean, isFetchXmlFalse, isFetchXmlTrue } from '../models/fetch-xml-boolean';
import { NODE_TYPES } from '../models/node-types';
import { AttributeData } from '../models/constants/attribute-data';
import { NodeAttribute } from '../models/node-attribute';
import { QueryNode } from '../models/query-node';
import { ValidationResult } from '../models/validation-result';
import { AttributeFactoryService } from './attribute-services/attribute-factory.service';
import { ValidatorCatalogService } from './attribute-services/validator-catalog.service';
import { NodeTreeService } from './node-tree.service';
import { isAggregateQuery } from './query-warnings';
import { provideQueryBuilderTesting } from './query-builder-test-providers';

describe('FetchXML boolean flags', () => {
  let root: QueryNode;
  let factory: AttributeFactoryService;
  let catalog: ValidatorCatalogService;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: provideQueryBuilderTesting() });
    root = TestBed.inject(NodeTreeService).getNodeTree().value.root;
    factory = TestBed.inject(AttributeFactoryService);
    catalog = TestBed.inject(ValidatorCatalogService);
  });

  function result(validator: 'boolean' | 'filterType', value: string): ValidationResult {
    const attribute: NodeAttribute = factory.createAttribute('top', root, value);
    let last: ValidationResult;
    (catalog.getAttributeValidators([validator])[0].validate(attribute) as Observable<ValidationResult>)
      .subscribe(r => last = r).unsubscribe();
    return last;
  }

  it('reads true and 1 as on, false and 0 as off', () => {
    for (const value of ['true', '1', ' 1 ']) { expect(isFetchXmlTrue(value)).toBeTrue(); }
    for (const value of ['false', '0', '', null, undefined, 'yes', 'True']) { expect(isFetchXmlTrue(value)).toBeFalse(); }
    for (const value of ['false', '0']) { expect(isFetchXmlFalse(value)).toBeTrue(); }
    expect(isFetchXmlFalse('')).toBeFalse();
  });

  it('accepts true, false, 1, 0 and empty as a boolean, and nothing else', () => {
    for (const value of ['true', 'false', '1', '0', '']) { expect(result('boolean', value).isValid).withContext(value).toBeTrue(); }
    for (const value of ['yes', 'True', '2']) { expect(result('boolean', value).isValid).withContext(value).toBeFalse(); }
  });

  it('accepts only lower case and / or as a filter type', () => {
    for (const value of ['and', 'or', '']) { expect(result('filterType', value).isValid).withContext(value).toBeTrue(); }
    for (const value of ['AND', 'xor', 'Or']) { expect(result('filterType', value).isValid).withContext(value).toBeFalse(); }
  });

  it('checks the flags of filter and order with the boolean validator', () => {
    const flags = (tag: 'filter' | 'order') => NODE_TYPES[tag].attributes.filter(a => a.validators?.includes('boolean')).map(a => a.name);
    expect(flags('filter')).toEqual(['isquickfindfields', 'overridequickfindrecordlimitenabled', 'overridequickfindrecordlimitdisabled']);
    expect(flags('order')).toEqual(['descending']);
  });

  it('treats aggregate="1" as an aggregate query', () => {
    root.setAttribute(AttributeData.Root.Aggregate, '1');
    expect(isAggregateQuery(root)).toBeTrue();
  });
});
