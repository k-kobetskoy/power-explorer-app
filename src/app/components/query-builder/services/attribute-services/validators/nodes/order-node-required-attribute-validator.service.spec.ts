import { TestBed, fakeAsync, flush } from '@angular/core/testing';
import { AttributeData } from 'src/app/components/query-builder/models/constants/attribute-data';
import { QueryNodeData } from 'src/app/components/query-builder/models/constants/query-node-data';
import { QueryNode } from 'src/app/components/query-builder/models/query-node';
import { NodeTreeService } from '../../../node-tree.service';
import { provideQueryBuilderTesting } from '../../../query-builder-test-providers';
import { ValidationResult } from '../../../validation.service';

describe('OrderNodeRequiredAttributeValidatorService', () => {
  let nodeTree: NodeTreeService;
  let entity: QueryNode;
  let order: QueryNode;
  let orderResult: ValidationResult;
  let treeResult: ValidationResult;

  const root = () => nodeTree.getNodeTree().value.root;

  function addAttribute(parent: QueryNode, values: { name?: string; alias?: string; aggregate?: string; groupby?: string }): QueryNode {
    const node = nodeTree.addNode(QueryNodeData.Attribute.NodeName, parent);
    if (values.name) node.setAttribute(AttributeData.Attribute.Name, values.name);
    if (values.alias) node.setAttribute(AttributeData.Attribute.Alias, values.alias);
    if (values.aggregate) node.setAttribute(AttributeData.Attribute.Aggregate, values.aggregate);
    if (values.groupby) node.setAttribute(AttributeData.Attribute.GroupBy, values.groupby);
    return node;
  }

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: provideQueryBuilderTesting() });
    nodeTree = TestBed.inject(NodeTreeService);
    nodeTree.validationResult$.subscribe(result => treeResult = result);

    entity = root().next!;
    entity.setAttribute(AttributeData.Entity.Name, 'account');
    order = nodeTree.addNode(QueryNodeData.Order.NodeName, entity);
    order.validationResult$.subscribe(result => orderResult = result);
  });

  const orderErrors = () => orderResult.errors;
  const orderFields = () => orderResult.targets?.map(target => target.field);

  describe('in an ordinary query', () => {
    it('asks a new order for an attribute, after the user leaves the field, and blocks the query', fakeAsync(() => {
      expect(orderErrors()).toEqual(['Order needs an attribute.']);
      expect(orderResult.targets).toEqual([{ field: 'attribute', afterLeave: true }]);
      expect(treeResult.isValid).toBe(false);
      flush();
    }));

    it('accepts an attribute', fakeAsync(() => {
      order.setAttribute(AttributeData.Order.Attribute, 'name');

      expect(orderResult.isValid).toBe(true);
      expect(treeResult.isValid).toBe(true);
      flush();
    }));

    it('takes a cleared or blank attribute for a missing one', fakeAsync(() => {
      order.setAttribute(AttributeData.Order.Attribute, 'name');
      order.setAttribute(AttributeData.Order.Attribute, '');
      expect(orderErrors()).toEqual(['Order needs an attribute.']);

      order.setAttribute(AttributeData.Order.Attribute, '   ');
      expect(orderErrors()).toEqual(['Order needs an attribute.']);
      flush();
    }));

    it('rejects an alias, alone or next to an attribute, and asks for a column', fakeAsync(() => {
      order.setAttribute(AttributeData.Order.Alias, 'total');
      expect(orderErrors()).toEqual(["Sorting by the alias 'total' works only in an aggregate query. Choose a column."]);
      expect(orderFields()).toEqual(['attribute']);

      order.setAttribute(AttributeData.Order.Attribute, 'name');
      expect(orderErrors()).toEqual(["Sorting by the alias 'total' works only in an aggregate query. Choose a column."]);

      order.setAttribute(AttributeData.Order.Alias, '');
      expect(orderResult.isValid).toBe(true);
      flush();
    }));
  });

  describe('in an aggregate query', () => {
    beforeEach(() => {
      root().setAttribute(AttributeData.Root.Aggregate, 'true');
      addAttribute(entity, { name: 'name', alias: 'city', groupby: 'true' });
      addAttribute(entity, { name: 'accountid', alias: 'total', aggregate: 'count' });
    });

    it('asks a new order for an alias, after the user leaves the field', fakeAsync(() => {
      expect(orderErrors()).toEqual(['Choose an alias to sort by.']);
      expect(orderResult.targets).toEqual([{ field: 'alias', afterLeave: true }]);
      flush();
    }));

    it('accepts the alias of a grouped attribute and of an aggregated one', fakeAsync(() => {
      order.setAttribute(AttributeData.Order.Alias, 'city');
      expect(orderResult.isValid).toBe(true);

      order.setAttribute(AttributeData.Order.Alias, 'total');
      expect(orderResult.isValid).toBe(true);
      expect(treeResult.isValid).toBe(true);
      flush();
    }));

    it('compares the alias without case, as Dataverse does', fakeAsync(() => {
      order.setAttribute(AttributeData.Order.Alias, 'CITY');

      expect(orderResult.isValid).toBe(true);
      flush();
    }));

    it('takes a blank alias for a missing one', fakeAsync(() => {
      order.setAttribute(AttributeData.Order.Alias, '  ');

      expect(orderErrors()).toEqual(['Choose an alias to sort by.']);
      flush();
    }));

    it('rejects an attribute, alone or next to an alias, and names the column', fakeAsync(() => {
      order.setAttribute(AttributeData.Order.Attribute, 'name');
      expect(orderErrors()).toEqual(["An aggregate query sorts by an alias. Choose one to replace the column 'name'."]);
      expect(orderFields()).toEqual(['alias']);
      expect(orderResult.targets![0].afterLeave).toBeFalsy();

      order.setAttribute(AttributeData.Order.Alias, 'city');
      expect(orderErrors()).toEqual(["An aggregate query sorts by an alias. Choose one to replace the column 'name'."]);

      order.setAttribute(AttributeData.Order.Attribute, '');
      expect(orderResult.isValid).toBe(true);
      flush();
    }));

    it('rejects an alias that no grouped or aggregated attribute has', fakeAsync(() => {
      order.setAttribute(AttributeData.Order.Alias, 'missing');

      expect(orderErrors()).toEqual(["No attribute with Group by or a function has the alias 'missing'."]);
      expect(orderFields()).toEqual(['alias']);
      flush();
    }));

    it('does not offer the alias of an attribute that has neither Group by nor a function', fakeAsync(() => {
      addAttribute(entity, { name: 'telephone1', alias: 'phone' });
      order.setAttribute(AttributeData.Order.Alias, 'phone');

      expect(orderResult.isValid).toBe(false);
      flush();
    }));

    it('follows the aliases being edited', fakeAsync(() => {
      const city = entity.next && [...nodeTree.getNodeTree().value].find(node => node.tagName === 'attribute');
      order.setAttribute(AttributeData.Order.Alias, 'city');
      expect(orderResult.isValid).toBe(true);

      city!.setAttribute(AttributeData.Attribute.Alias, 'town');
      expect(orderErrors()).toEqual(["No attribute with Group by or a function has the alias 'city'."]);

      city!.setAttribute(AttributeData.Attribute.Alias, 'city');
      expect(orderResult.isValid).toBe(true);
      flush();
    }));

    it('follows aggregate being switched off and on', fakeAsync(() => {
      order.setAttribute(AttributeData.Order.Alias, 'total');
      expect(orderResult.isValid).toBe(true);

      root().setAttribute(AttributeData.Root.Aggregate, 'false');
      expect(orderErrors()).toEqual(["Sorting by the alias 'total' works only in an aggregate query. Choose a column."]);

      root().setAttribute(AttributeData.Root.Aggregate, 'true');
      expect(orderResult.isValid).toBe(true);
      flush();
    }));

    it('marks both orders that sort by the same alias, whatever its case', fakeAsync(() => {
      const second = nodeTree.addNode(QueryNodeData.Order.NodeName, entity);
      let secondResult!: ValidationResult;
      second.validationResult$.subscribe(result => secondResult = result);

      order.setAttribute(AttributeData.Order.Alias, 'city');
      second.setAttribute(AttributeData.Order.Alias, 'City');

      expect(orderErrors()).toEqual(["The alias 'city' is already used in another order of this entity."]);
      expect(secondResult.errors).toEqual(["The alias 'City' is already used in another order of this entity."]);

      second.setAttribute(AttributeData.Order.Alias, 'total');
      expect(orderResult.isValid).toBe(true);
      expect(secondResult.isValid).toBe(true);
      flush();
    }));

    describe('with a link-entity', () => {
      let link: QueryNode;
      let linkOrder: QueryNode;
      let linkOrderResult: ValidationResult;

      beforeEach(() => {
        link = nodeTree.addNode(QueryNodeData.Link.NodeName, entity);
        link.setAttribute(AttributeData.Link.Entity, 'contact');
        link.setAttribute(AttributeData.Link.Alias, 'c');
        addAttribute(link, { name: 'lastname', alias: 'last', groupby: 'true' });
        linkOrder = nodeTree.addNode(QueryNodeData.Order.NodeName, link);
        linkOrder.validationResult$.subscribe(result => linkOrderResult = result);
      });

      it('looks an order of the entity up among the aliases of the entity, not of the link', fakeAsync(() => {
        order.setAttribute(AttributeData.Order.Alias, 'last');

        expect(orderErrors()).toEqual(["No attribute with Group by or a function has the alias 'last'."]);
        flush();
      }));

      it('looks an order with an entity up among the aliases of that link', fakeAsync(() => {
        order.setAttribute(AttributeData.Order.Entity, 'c');
        order.setAttribute(AttributeData.Order.Alias, 'last');
        expect(orderResult.isValid).toBe(true);

        order.setAttribute(AttributeData.Order.Alias, 'city');
        expect(orderErrors()).toEqual(["No attribute with Group by or a function has the alias 'city'."]);
        flush();
      }));

      it('looks an order inside the link up among the aliases of the link only', fakeAsync(() => {
        linkOrder.setAttribute(AttributeData.Order.Alias, 'last');
        expect(linkOrderResult.isValid).toBe(true);

        linkOrder.setAttribute(AttributeData.Order.Alias, 'city');
        expect(linkOrderResult.errors).toEqual(["No attribute with Group by or a function has the alias 'city'."]);
        flush();
      }));

      it('leaves an entity that nothing answers to to its own error', fakeAsync(() => {
        order.setAttribute(AttributeData.Order.Entity, 'zz');
        order.setAttribute(AttributeData.Order.Alias, 'anything');

        expect(orderErrors().join(' ')).not.toContain('No attribute with Group by');
        flush();
      }));

      it('does not take the same alias of two entities for a duplicate', fakeAsync(() => {
        addAttribute(link, { name: 'firstname', alias: 'city', groupby: 'true' });
        order.setAttribute(AttributeData.Order.Alias, 'city');
        linkOrder.setAttribute(AttributeData.Order.Alias, 'city');

        expect(orderResult.isValid).toBe(true);
        expect(linkOrderResult.isValid).toBe(true);
        flush();
      }));
    });
  });
});
