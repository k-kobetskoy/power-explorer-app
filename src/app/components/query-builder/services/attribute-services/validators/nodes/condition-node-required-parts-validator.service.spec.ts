import { TestBed, fakeAsync, flush } from '@angular/core/testing';
import { AttributeData } from 'src/app/components/query-builder/models/constants/attribute-data';
import { QueryNodeData } from 'src/app/components/query-builder/models/constants/query-node-data';
import { QueryNode } from 'src/app/components/query-builder/models/query-node';
import { FilterStaticData } from 'src/app/components/query-builder/models/constants/ui/filter-static-data';
import { MultiValueNodesService } from '../../../multi-value-nodes.service';
import { NodeTreeService } from '../../../node-tree.service';
import { provideQueryBuilderTesting } from '../../../query-builder-test-providers';
import { ValidationResult } from '../../../validation.service';

describe('ConditionNodeRequiredPartsValidatorService', () => {
  let nodeTree: NodeTreeService;
  let multiValues: MultiValueNodesService;
  let condition: QueryNode;
  let conditionResult: ValidationResult;
  let treeResult: ValidationResult;

  const errors = () => conditionResult.errors;

  function configure(operator: string, attribute: string | null = 'name') {
    if (attribute !== null) condition.setAttribute(AttributeData.Condition.Attribute, attribute);
    condition.setAttribute(AttributeData.Condition.Operator, operator);
  }

  function addValue(text: string): QueryNode {
    const valueNode = nodeTree.addValueNode(condition, '');
    if (text) valueNode.setAttribute(AttributeData.Value.InnerText, text);
    return valueNode;
  }

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: provideQueryBuilderTesting() });
    nodeTree = TestBed.inject(NodeTreeService);
    multiValues = TestBed.inject(MultiValueNodesService);
    nodeTree.validationResult$.subscribe(result => treeResult = result);

    const entity = nodeTree.getNodeTree().value.root.next;
    entity!.setAttribute(AttributeData.Entity.Name, 'account');
    // A new filter comes with a condition under it
    condition = nodeTree.addNode(QueryNodeData.Filter.NodeName, entity).next!;
    condition.validationResult$.subscribe(result => conditionResult = result);
  });

  it('asks for a column and a value from a new condition, and blocks the query', fakeAsync(() => {
    expect(conditionResult.isValid).toBe(false);
    expect(errors()).toEqual([`Attribute 'attribute' is required.`, `Operator 'eq' needs a value.`]);
    expect(treeResult.isValid).toBe(false);
    flush();
  }));

  it('accepts a column with an operator and a value', fakeAsync(() => {
    configure('eq');
    condition.setAttribute(AttributeData.Condition.Value, 'x');

    expect(conditionResult.isValid).toBe(true);
    expect(treeResult.isValid).toBe(true);
    flush();
  }));

  it('treats an empty attribute as missing', fakeAsync(() => {
    configure('null', '  ');

    expect(errors()).toEqual([`Attribute 'attribute' is required.`]);
    flush();
  }));

  it('does not take a blank value for a value', fakeAsync(() => {
    configure('eq');
    condition.setAttribute(AttributeData.Condition.Value, '   ');

    expect(errors()).toEqual([`Operator 'eq' needs a value.`]);
    flush();
  }));

  it('takes valueof, a comparison with another column, for a value', fakeAsync(() => {
    configure('eq');
    expect(conditionResult.isValid).toBe(false);

    condition.setAttribute(AttributeData.Condition.ValueOf, 'revenue');

    expect(conditionResult.isValid).toBe(true);
    flush();
  }));

  it('asks for a column from an empty valueof, on the valueof field (PER-173)', fakeAsync(() => {
    configure('eq');
    condition.setAttribute(AttributeData.Condition.ValueOf, '');

    expect(errors()).toEqual([`Operator 'eq' needs a column to compare with.`]);
    expect(conditionResult.targets).toEqual([{ field: 'valueof' }]);

    condition.setAttribute(AttributeData.Condition.ValueOf, 'revenue');
    expect(conditionResult.isValid).toBe(true);
    flush();
  }));

  it('leaves an operator that cannot compare columns to the column comparison check (PER-173)', fakeAsync(() => {
    configure('like');
    condition.setAttribute(AttributeData.Condition.ValueOf, '');

    expect(errors().filter(message => message.includes('needs a'))).toEqual([]);
    flush();
  }));

  it('does not ask for a value when the operator takes none, whatever its case', fakeAsync(() => {
    configure('null');
    expect(conditionResult.isValid).toBe(true);

    condition.setAttribute(AttributeData.Condition.Operator, 'NOT-NULL');
    expect(conditionResult.isValid).toBe(true);

    condition.setAttribute(AttributeData.Condition.Operator, 'This-Month');
    expect(conditionResult.isValid).toBe(true);
    flush();
  }));

  it('follows the operator: a value is asked for again when it changes to eq', fakeAsync(() => {
    configure('null');
    expect(conditionResult.isValid).toBe(true);

    condition.setAttribute(AttributeData.Condition.Operator, 'eq');

    expect(errors()).toEqual([`Operator 'eq' needs a value.`]);
    flush();
  }));

  describe('operators with several values', () => {
    it('asks for at least one value, whatever the case of the operator', fakeAsync(() => {
      configure('IN');
      expect(errors()).toEqual([`Operator 'IN' needs at least one value.`]);

      condition.setAttribute(AttributeData.Condition.Operator, 'not-in');
      expect(errors()).toEqual([`Operator 'not-in' needs at least one value.`]);
      flush();
    }));

    it('does not take the value attribute for a <value> element', fakeAsync(() => {
      configure('in');
      condition.setAttribute(AttributeData.Condition.Value, 'x');

      expect(errors()).toEqual([`Operator 'in' needs at least one value.`]);
      flush();
    }));

    it('does not count a <value> without text, and follows its text', fakeAsync(() => {
      configure('in');
      const valueNode = addValue('');
      expect(conditionResult.isValid).toBe(false);

      valueNode.setAttribute(AttributeData.Value.InnerText, 'a');
      expect(conditionResult.isValid).toBe(true);

      valueNode.setAttribute(AttributeData.Value.InnerText, '  ');
      expect(conditionResult.isValid).toBe(false);
      flush();
    }));

    it('clears the error when a value is added and brings it back when the last one is removed', fakeAsync(() => {
      configure('in');
      expect(conditionResult.isValid).toBe(false);

      const valueNode = addValue('a');
      expect(conditionResult.isValid).toBe(true);
      expect(treeResult.isValid).toBe(true);

      nodeTree.removeNode(valueNode);
      expect(errors()).toEqual([`Operator 'in' needs at least one value.`]);
      expect(treeResult.isValid).toBe(false);
      flush();
    }));

    it('clears the error when values are typed with commas', fakeAsync(() => {
      configure('in');

      multiValues.processMultiValues(condition, 'a, b');

      expect(conditionResult.isValid).toBe(true);
      flush();
    }));

    it('counts the values the same way after the operator changes', fakeAsync(() => {
      configure('eq');
      addValue('a');
      expect(errors()).toEqual([`Operator 'eq' takes one value in the 'value' attribute, not <value> elements.`]);

      condition.setAttribute(AttributeData.Condition.Operator, 'in');
      expect(conditionResult.isValid).toBe(true);
      flush();
    }));
  });

  describe('<value> elements under an operator with one value (PER-146)', () => {
    const reason = `Operator 'eq' takes one value in the 'value' attribute, not <value> elements.`;

    it('names the reason on the Value field, instead of asking for a value', fakeAsync(() => {
      configure('eq');
      addValue('abc');

      expect(errors()).toEqual([reason]);
      expect(conditionResult.targets).toEqual([{ field: 'value' }]);
      expect(treeResult.isValid).toBe(false);
      flush();
    }));

    it('flags the value attribute together with a <value> element', fakeAsync(() => {
      configure('eq');
      condition.setAttribute(AttributeData.Condition.Value, 'abc');
      addValue('def');

      expect(errors()).toEqual([reason]);
      flush();
    }));

    it('flags an empty <value> element', fakeAsync(() => {
      configure('eq');
      addValue('');

      expect(errors()).toEqual([reason]);
      flush();
    }));

    it('goes when the <value> element is removed', fakeAsync(() => {
      configure('eq');
      condition.setAttribute(AttributeData.Condition.Value, 'abc');
      const valueNode = addValue('def');
      expect(conditionResult.isValid).toBe(false);

      nodeTree.removeNode(valueNode);

      expect(conditionResult.isValid).toBe(true);
      flush();
    }));

    it('leaves In with <value> elements alone', fakeAsync(() => {
      configure('in');
      addValue('a');

      expect(conditionResult.isValid).toBe(true);
      flush();
    }));

    it('flags a <value> element next to valueof too', fakeAsync(() => {
      configure('eq');
      condition.setAttribute(AttributeData.Condition.ValueOf, 'revenue');
      addValue('a');

      expect(errors()).toEqual([reason]);
      flush();
    }));

    it('does not touch an operator without a value', fakeAsync(() => {
      configure('null');
      addValue('a');

      expect(conditionResult.isValid).toBe(true);
      flush();
    }));
  });

  describe('operators with exactly two values', () => {
    const operators = [
      'between', 'not-between',
      'in-fiscal-period-and-year', 'in-or-after-fiscal-period-and-year', 'in-or-before-fiscal-period-and-year',
    ];

    it('is every one of the operators the form treats so', () => {
      expect(operators.every(operator => FilterStaticData.isTwoValueOperator(operator))).toBe(true);
      expect([...FilterStaticData.TwoValueOperators].sort()).toEqual([...operators].sort());
      expect(FilterStaticData.TwoValueOperators.every(operator => FilterStaticData.isMultiValueOperator(operator))).toBe(true);
    });

    operators.forEach(operator => {
      it(`${operator}: accepts two values and refuses none, one or three`, fakeAsync(() => {
        const message = `Operator '${operator}' needs exactly two values.`;
        configure(operator);
        expect(errors()).toEqual([message]);

        const first = addValue('1');
        expect(errors()).toEqual([message]);

        addValue('2');
        expect(conditionResult.isValid).toBe(true);

        const third = addValue('3');
        expect(errors()).toEqual([message]);

        nodeTree.removeNode(third);
        expect(conditionResult.isValid).toBe(true);

        nodeTree.removeNode(first);
        expect(errors()).toEqual([message]);
        flush();
      }));
    });

    it('ignores the case of the operator', fakeAsync(() => {
      configure('Between');
      addValue('1');
      addValue('2');
      expect(conditionResult.isValid).toBe(true);

      condition.setAttribute(AttributeData.Condition.Operator, 'NOT-BETWEEN');
      expect(conditionResult.isValid).toBe(true);

      addValue('');
      expect(errors()).toEqual([`Operator 'NOT-BETWEEN' needs exactly two values.`]);
      flush();
    }));

    operators.forEach(operator => {
      it(`${operator}: refuses two filled values and an empty one, and clears the error when the empty one is removed`, fakeAsync(() => {
        const message = `Operator '${operator}' needs exactly two values.`;
        configure(operator);
        addValue('1');
        addValue('2');
        const empty = addValue('');
        expect(errors()).toEqual([message]);

        nodeTree.removeNode(empty);
        expect(conditionResult.isValid).toBe(true);
        flush();
      }));
    });

    it('keeps the error when the empty third value is filled, as there are three values', fakeAsync(() => {
      configure('between');
      addValue('1');
      addValue('2');
      const third = addValue('');
      expect(conditionResult.isValid).toBe(false);

      third.setAttribute(AttributeData.Value.InnerText, '3');
      expect(errors()).toEqual([`Operator 'between' needs exactly two values.`]);
      flush();
    }));

    it('counts a blank value as an empty one', fakeAsync(() => {
      configure('between');
      addValue('1');
      addValue('2');
      addValue('   ');

      expect(conditionResult.isValid).toBe(false);
      flush();
    }));

    it('follows the text of the values', fakeAsync(() => {
      configure('between');
      const first = addValue('1');
      const second = addValue('2');
      expect(conditionResult.isValid).toBe(true);

      second.setAttribute(AttributeData.Value.InnerText, '');
      expect(conditionResult.isValid).toBe(false);

      second.setAttribute(AttributeData.Value.InnerText, '5');
      first.setAttribute(AttributeData.Value.InnerText, '1');
      expect(conditionResult.isValid).toBe(true);
      flush();
    }));

    it('clears the error when the second value is typed with a comma', fakeAsync(() => {
      configure('between');
      addValue('1');
      expect(conditionResult.isValid).toBe(false);

      multiValues.processMultiValues(condition, '2');

      expect(conditionResult.isValid).toBe(true);
      flush();
    }));
  });

  it('keeps the other conditions of the tree apart', fakeAsync(() => {
    const filter = condition.parent;
    const second = nodeTree.addNode(QueryNodeData.Condition.NodeName, filter);
    let secondResult!: ValidationResult;
    second.validationResult$.subscribe(result => secondResult = result);
    second.setAttribute(AttributeData.Condition.Attribute, 'name');
    second.setAttribute(AttributeData.Condition.Value, 'x');
    configure('in');

    nodeTree.addValueNode(condition, 'a');

    expect(secondResult.isValid).toBe(true);
    expect(conditionResult.isValid).toBe(true);
    flush();
  }));
});
