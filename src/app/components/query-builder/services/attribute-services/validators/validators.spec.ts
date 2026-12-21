import { BehaviorSubject, NEVER, Observable, firstValueFrom, of } from 'rxjs';
import { AttributeEntityService } from '../../entity-services/attribute-entity.service';
import { NodeAttribute } from '../../../models/node-attribute';
import { QueryNode } from '../../../models/query-node';
import { QueryNodeTree } from '../../../models/query-node-tree';
import { QueryNodeData } from '../../../models/constants/query-node-data';
import { ValidationResult } from '../../validation.service';
import { couldNotCheck } from '../../../models/validation-result';
import { AttributeAliasValueValidatorService } from './attributes/attribute-alias-value-validator.service';
import { TypeBooleanValidatorService } from './attributes/parser/type-boolean-validator.service';
import { AttributeConditionOperatorValidatorService } from './attributes/parser/attribute-condition-operator-validator.service';
import { FilterStaticData } from 'src/app/components/query-builder/models/constants/ui/filter-static-data';
import { AttributeData } from 'src/app/components/query-builder/models/constants/attribute-data';
import { AttributeType } from 'src/app/components/query-builder/models/constants/dataverse/attribute-types';
import { AttributeAggregateFunctionNameValidatorService } from './attributes/parser/attribute-aggregate-function-name-validator.service';
import { AttributeDateGroupingNameValidatorService } from './attributes/parser/attribute-dategrouping-name-validator.service';
import { EntityNodeRequiredNameValidatorService } from './nodes/entity-node-required-name-validator.service';
import { RequiredNodeValidatorService } from './tree/required-node-validator.service';
import { AttributeNameWithParentEntityServerValidatorService } from './attributes/attribute-name-with-parent-entity-server-validator.service';
import { FromAttributeLinkEntityServerValidatorService } from './attributes/from-attribute-link-entity-server-validator.service';
import { ToAttributeLinkEntityServerValidatorService } from './attributes/to-attribute-link-entity-server-validator.service';

// These validators only read `value$` / `attributes$` / `root`, so light stubs are enough.
function attributeWithValue(value: string): NodeAttribute {
  return { value$: new BehaviorSubject<string>(value) } as unknown as NodeAttribute;
}

function nodeWithAttributes(editorNames: string[]): QueryNode {
  const attributes = editorNames.map(editorName => ({ editorName }) as NodeAttribute);
  return { attributes$: new BehaviorSubject<NodeAttribute[]>(attributes) } as unknown as QueryNode;
}

function treeOf(...nodeNames: string[]): BehaviorSubject<QueryNodeTree> {
  const tree = new QueryNodeTree();
  let previous: QueryNode = null;
  for (const nodeName of nodeNames) {
    const node = { nodeName, next: null } as QueryNode;
    if (previous) {
      previous.next = node;
    } else {
      tree.root = node;
    }
    previous = node;
  }
  return new BehaviorSubject<QueryNodeTree>(tree);
}

function validateValue(validator: { validate(attribute: NodeAttribute): any }, value: string): Promise<ValidationResult> {
  return firstValueFrom(validator.validate(attributeWithValue(value)));
}

describe('Attribute validators', () => {
  describe('AttributeAliasValueValidatorService', () => {
    const validator = new AttributeAliasValueValidatorService();

    it('accepts an empty value and a regular alias', async () => {
      expect((await validateValue(validator, '')).isValid).toBeTrue();
      expect((await validateValue(validator, 'acc_1')).isValid).toBeTrue();
    });

    it('rejects an alias that starts with a digit or contains whitespace', async () => {
      const startsWithDigit = await validateValue(validator, '1acc');
      expect(startsWithDigit.isValid).toBeFalse();
      expect(startsWithDigit.errors.length).toBe(1);
      expect((await validateValue(validator, 'my alias')).isValid).toBeFalse();
    });
  });

  describe('TypeBooleanValidatorService', () => {
    const validator = new TypeBooleanValidatorService();

    it('accepts true, false, 1, 0 and an empty value', async () => {
      expect((await validateValue(validator, 'true')).isValid).toBeTrue();
      expect((await validateValue(validator, 'false')).isValid).toBeTrue();
      expect((await validateValue(validator, '1')).isValid).toBeTrue();
      expect((await validateValue(validator, '0')).isValid).toBeTrue();
      expect((await validateValue(validator, '')).isValid).toBeTrue();
    });

    it('rejects anything else', async () => {
      expect((await validateValue(validator, 'True')).isValid).toBeFalse();
      expect((await validateValue(validator, 'yes')).isValid).toBeFalse();
    });
  });

  describe('AttributeAggregateFunctionNameValidatorService', () => {
    const validator = new AttributeAggregateFunctionNameValidatorService();

    it('accepts known aggregate functions', async () => {
      for (const name of ['avg', 'count', 'countcolumn', 'max', 'min', 'sum']) {
        expect((await validateValue(validator, name)).isValid).withContext(name).toBeTrue();
      }
    });

    it('rejects an unknown function with a message naming it', async () => {
      const result = await validateValue(validator, 'median');
      expect(result.isValid).toBeFalse();
      expect(result.errors[0]).toContain('median');
    });
  });

  describe('AttributeConditionOperatorValidatorService', () => {
    const validator = new AttributeConditionOperatorValidatorService();

    it('rejects operators FetchXML does not have', async () => {
      for (const name of ['contains', 'does-not-contain']) {
        const result = await validateValue(validator, name);
        expect(result.isValid).withContext(name).toBeFalse();
        expect(result.errors[0]).toBe(`'${name}' is not a valid condition operator`);
      }
    });

    it('rejects not-on, any case, which Dataverse answers with "Unknown Condition Operator" (PER-208)', async () => {
      for (const name of ['not-on', 'NOT-ON', ' not-on ']) {
        const result = await validateValue(validator, name);
        expect(result.isValid).withContext(name).toBeFalse();
        expect(result.errors).withContext(name).toEqual([`Dataverse does not support the operator 'not-on'`]);
      }
    });

    it('accepts valid operators, any case, and an empty value', async () => {
      for (const name of ['like', 'neq', 'contain-values', 'eq-userteams', 'EQ', ' eq ', '']) {
        expect((await validateValue(validator, name)).isValid).withContext(name).toBeTrue();
      }
    });

    it('knows every operator offered by the UI lists', () => {
      const offered = Object.values(AttributeType).flatMap(type => FilterStaticData.operatorOptions(type).map(o => o.value));
      expect(offered.length).toBeGreaterThan(0);
      for (const value of offered) {
        expect(AttributeData.ConditionOperators).withContext(value).toContain(value);
      }
    });
  });

  describe('AttributeDateGroupingNameValidatorService', () => {
    const validator = new AttributeDateGroupingNameValidatorService();

    it('accepts known date groupings and rejects unknown ones', async () => {
      expect((await validateValue(validator, 'fiscal-year')).isValid).toBeTrue();
      expect((await validateValue(validator, 'decade')).isValid).toBeFalse();
    });
  });
});

describe('Server-backed attribute name validators', () => {
  const columns = [{ logicalName: 'name' }, { logicalName: 'accountid' }];
  const service = { hasActiveEnvironment: true, getAttributes: () => of(columns), getJoinAttributes: () => of(columns), getJoinColumns: () => of({ usable: columns, unsupported: [] }) } as any;

  // The node holding the attribute under test has a valid `name` attribute and is its own parent entity
  function attributeUnderTest(value: string): NodeAttribute {
    const entityName = { editorName: 'name', value$: new BehaviorSubject('account'), validationResult$: of({ isValid: true, errors: [] }) } as unknown as NodeAttribute;
    const node = { attributes$: new BehaviorSubject([entityName]), getParentEntity: () => node, parentEntity$: () => of(node) } as unknown as QueryNode;
    return { value$: new BehaviorSubject(value), parentNode: node, destroyed$: NEVER } as unknown as NodeAttribute;
  }

  function verdict(validator: { validate(a: NodeAttribute): any }, value: string): Promise<boolean> {
    return firstValueFrom(validator.validate(attributeUnderTest(value))).then((r: ValidationResult) => r.isValid);
  }

  it('attribute name is compared exactly: spaces and a different case are invalid', async () => {
    const validator = new AttributeNameWithParentEntityServerValidatorService(service);
    expect(await verdict(validator, 'name')).toBeTrue();
    expect(await verdict(validator, ' name ')).toBeFalse();
    expect(await verdict(validator, 'NAME')).toBeFalse();
  });

  describe('texts of the failures (PER-153)', () => {
    const unsupported = { logicalName: 'entityimage', attributeType: 'Virtual' };
    const withColumns = {
      hasActiveEnvironment: true,
      getAttributes: () => of(columns),
      getJoinColumns: () => of({ usable: columns, unsupported: [unsupported] })
    } as unknown as AttributeEntityService;
    const emptyService = { ...withColumns, getAttributes: () => of([]), getJoinColumns: () => of({ usable: [], unsupported: [] }) } as unknown as AttributeEntityService;

    function attributeOf(value: string, entityNameResult: ValidationResult = { isValid: true, errors: [] }): NodeAttribute {
      const entityName = { editorName: 'name', value$: new BehaviorSubject('account'), validationResult$: of(entityNameResult) } as unknown as NodeAttribute;
      const node = { attributes$: new BehaviorSubject([entityName]), getParentEntity: () => node, parentEntity$: () => of(node) } as unknown as QueryNode;
      return { value$: new BehaviorSubject(value), parentNode: node, destroyed$: NEVER } as unknown as NodeAttribute;
    }

    const errorsOf = (validator: { validate(a: NodeAttribute): Observable<ValidationResult> }, attribute: NodeAttribute): Promise<string[]> =>
      firstValueFrom(validator.validate(attribute)).then(result => result.errors);

    const notValid: ValidationResult = { isValid: false, errors: ["Entity 'account' not found."] };
    const notChecked = couldNotCheck(new Error('offline'));

    it('names the parent that could not be checked apart from the parent that is not valid', async () => {
      for (const create of [
        () => new AttributeNameWithParentEntityServerValidatorService(withColumns),
        () => new ToAttributeLinkEntityServerValidatorService(withColumns)
      ]) {
        expect(await errorsOf(create(), attributeOf('name', notValid))).toEqual(['Parent entity is not valid']);
        expect(await errorsOf(create(), attributeOf('name', notChecked))).toEqual(['Parent entity could not be checked']);
      }
    });

    it('names the link entity that could not be checked apart from the one that is not valid', async () => {
      const from = new FromAttributeLinkEntityServerValidatorService(withColumns);

      expect(await errorsOf(from, attributeOf('name', notValid))).toEqual(['Link entity name is not valid']);
      expect(await errorsOf(from, attributeOf('name', notChecked))).toEqual(['Link entity could not be checked']);
    });

    it('gives From and To the same texts for a column that is missing and for one that a join does not support', async () => {
      const from = new FromAttributeLinkEntityServerValidatorService(withColumns);
      const to = new ToAttributeLinkEntityServerValidatorService(withColumns);

      for (const validator of [from, to]) {
        expect(await errorsOf(validator, attributeOf('nope'))).toEqual(["'nope' is not a column of account."]);
        expect(await errorsOf(validator, attributeOf('entityimage'))).toEqual(["'entityimage' is a column of account, but this app does not support joins on its type."]);
      }
    });

    it('says No columns loaded when the column list is empty, for the attribute name, From and To', async () => {
      for (const validator of [
        new AttributeNameWithParentEntityServerValidatorService(emptyService),
        new FromAttributeLinkEntityServerValidatorService(emptyService),
        new ToAttributeLinkEntityServerValidatorService(emptyService)
      ]) {
        expect(await errorsOf(validator, attributeOf('name'))).toEqual(['No columns loaded']);
      }
    });
  });

  it('From and To give the same verdict for the same text', async () => {
    const from = new FromAttributeLinkEntityServerValidatorService(service);
    const to = new ToAttributeLinkEntityServerValidatorService(service);
    for (const text of ['accountid', 'accountid ', 'ACCOUNTID']) {
      expect(await verdict(to, text)).withContext(`To "${text}"`).toBe(text === 'accountid');
      expect(await verdict(from, text)).withContext(`From "${text}"`).toBe(text === 'accountid');
    }
  });
});

describe('Node validators', () => {
  describe('EntityNodeRequiredNameValidatorService', () => {
    const validator = new EntityNodeRequiredNameValidatorService();

    it('is valid when the entity node has a name attribute', async () => {
      const result = await firstValueFrom(validator.validate(nodeWithAttributes(['name', 'alias'])));
      expect(result.isValid).toBeTrue();
    });

    it('is invalid without a name attribute', async () => {
      const result = await firstValueFrom(validator.validate(nodeWithAttributes(['alias'])));
      expect(result.isValid).toBeFalse();
      expect(result.errors).toEqual(['Entity name is required.']);
    });
  });
});

describe('Tree validators', () => {
  describe('RequiredNodeValidatorService', () => {
    const validator = new RequiredNodeValidatorService();

    it('is valid for fetch followed by entity', async () => {
      const result = await firstValueFrom(validator.validate(treeOf(QueryNodeData.Fetch.NodeName, QueryNodeData.Entity.NodeName)));
      expect(result.isValid).toBeTrue();
    });

    it('requires a fetch root', async () => {
      const result = await firstValueFrom(validator.validate(treeOf(QueryNodeData.Entity.NodeName)));
      expect(result.errors).toEqual(['Root node is required']);
    });

    it('requires an entity right after the root', async () => {
      expect((await firstValueFrom(validator.validate(treeOf(QueryNodeData.Fetch.NodeName)))).errors)
        .toEqual(['Entity node is required']);
      expect((await firstValueFrom(validator.validate(treeOf(QueryNodeData.Fetch.NodeName, QueryNodeData.Filter.NodeName)))).errors)
        .toEqual(['Entity node is required']);
    });
  });
});
