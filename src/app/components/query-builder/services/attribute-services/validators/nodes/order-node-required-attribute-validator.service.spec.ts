import { TestBed, fakeAsync, flush } from '@angular/core/testing';
import { AttributeData } from 'src/app/components/query-builder/models/constants/attribute-data';
import { QueryNodeData } from 'src/app/components/query-builder/models/constants/query-node-data';
import { QueryNode } from 'src/app/components/query-builder/models/query-node';
import { NodeTreeService } from '../../../node-tree.service';
import { provideQueryBuilderTesting } from '../../../query-builder-test-providers';
import { ValidationResult } from '../../../validation.service';

describe('OrderNodeRequiredAttributeValidatorService', () => {
  let nodeTree: NodeTreeService;
  let order: QueryNode;
  let orderResult: ValidationResult;
  let treeResult: ValidationResult;

  const root = () => nodeTree.getNodeTree().value.root;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: provideQueryBuilderTesting() });
    nodeTree = TestBed.inject(NodeTreeService);
    nodeTree.validationResult$.subscribe(result => treeResult = result);

    const entity = root().next;
    entity.setAttribute(AttributeData.Entity.Name, 'account');
    order = nodeTree.addNode(QueryNodeData.Order.NodeName, entity);
    order.validationResult$.subscribe(result => orderResult = result);
  });

  it('asks a new order for an attribute, and blocks the query', fakeAsync(() => {
    expect(orderResult.errors).toEqual(['Order needs an attribute.']);
    expect(treeResult.isValid).toBeFalse();
    flush();
  }));

  it('accepts an attribute', fakeAsync(() => {
    order.setAttribute(AttributeData.Order.Attribute, 'name');

    expect(orderResult.isValid).toBeTrue();
    expect(treeResult.isValid).toBeTrue();
    flush();
  }));

  it('takes a cleared or blank attribute for a missing one', fakeAsync(() => {
    order.setAttribute(AttributeData.Order.Attribute, 'name');
    order.setAttribute(AttributeData.Order.Attribute, '');
    expect(orderResult.errors).toEqual(['Order needs an attribute.']);

    order.setAttribute(AttributeData.Order.Attribute, '   ');
    expect(orderResult.errors).toEqual(['Order needs an attribute.']);
    flush();
  }));

  it('does not take an alias for the column of an ordinary query', fakeAsync(() => {
    order.setAttribute(AttributeData.Order.Alias, 'total');

    expect(orderResult.errors).toEqual(['Order needs an attribute.']);
    flush();
  }));

  describe('in an aggregate query', () => {
    beforeEach(() => root().setAttribute(AttributeData.Root.Aggregate, 'true'));

    it('names the alias in the message', fakeAsync(() => {
      expect(orderResult.errors).toEqual(['Order needs an attribute or an alias in an aggregate query.']);
      flush();
    }));

    it('accepts an alias alone', fakeAsync(() => {
      order.setAttribute(AttributeData.Order.Alias, 'total');

      expect(orderResult.isValid).toBeTrue();
      expect(treeResult.isValid).toBeTrue();
      flush();
    }));

    it('accepts an attribute alone', fakeAsync(() => {
      order.setAttribute(AttributeData.Order.Attribute, 'name');

      expect(orderResult.isValid).toBeTrue();
      flush();
    }));

    it('takes a blank alias for a missing one', fakeAsync(() => {
      order.setAttribute(AttributeData.Order.Alias, '  ');

      expect(orderResult.isValid).toBeFalse();
      flush();
    }));

    it('follows aggregate being switched off and on', fakeAsync(() => {
      order.setAttribute(AttributeData.Order.Alias, 'total');
      expect(orderResult.isValid).toBeTrue();

      root().setAttribute(AttributeData.Root.Aggregate, 'false');
      expect(orderResult.errors).toEqual(['Order needs an attribute.']);

      root().setAttribute(AttributeData.Root.Aggregate, 'true');
      expect(orderResult.isValid).toBeTrue();
      flush();
    }));
  });
});
