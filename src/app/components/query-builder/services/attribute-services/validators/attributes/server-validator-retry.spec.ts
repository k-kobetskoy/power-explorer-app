import { BehaviorSubject, Observable, Subject, defer, map, of, throwError } from 'rxjs';
import { NodeAttribute } from '../../../../models/node-attribute';
import { QueryNode } from '../../../../models/query-node';
import { VALID_RESULT, ValidationResult } from '../../../../models/validation-result';
import { AttributeNames } from '../../../../models/constants/attribute-names';
import { AttributeNameWithParentEntityServerValidatorService } from './attribute-name-with-parent-entity-server-validator.service';
import { ToAttributeLinkEntityServerValidatorService } from './to-attribute-link-entity-server-validator.service';
import { FromAttributeLinkEntityServerValidatorService } from './from-attribute-link-entity-server-validator.service';
import { EntityNameServerValidatorService } from './entity-name-server-validator.service';

const COULD_NOT_CHECK = 'Could not check: offline';

/** A load that fails the first `failures` times it is subscribed to, then answers with `data`. */
function flaky<T>(data: T, failures: number): { load: () => Observable<T>; calls: () => number } {
  let calls = 0;
  return {
    load: () => defer(() => ++calls <= failures ? throwError(() => new Error('offline')) : of(data)),
    calls: () => calls
  };
}

function attr(editorName: string, value: string, validationResult: ValidationResult = VALID_RESULT): NodeAttribute {
  return { editorName, value$: new BehaviorSubject<string>(value), validationResult$: of(validationResult), destroyed$: new Subject<void>() } as unknown as NodeAttribute;
}

function nodeOf(attributes: NodeAttribute[], parentEntity?: QueryNode): QueryNode {
  return {
    attributes$: new BehaviorSubject<NodeAttribute[]>(attributes),
    getParentEntity: () => parentEntity,
    parentEntity$: () => of(parentEntity)
  } as unknown as QueryNode;
}

function collect(result$: Observable<ValidationResult>): ValidationResult[] {
  const results: ValidationResult[] = [];
  result$.subscribe(result => results.push(result));
  return results;
}

const columns = [{ logicalName: 'name' }];

describe('server validators after a failed load', () => {
  let changes$: Subject<void>;

  beforeEach(() => changes$ = new Subject<void>());

  function attributeService(load: () => Observable<unknown>) {
    return { changes$, hasActiveEnvironment: true, getAttributes: load, getJoinAttributes: load,
      getJoinColumns: () => (load() as Observable<unknown[]>).pipe(map(usable => ({ usable, unsupported: [] }))) } as any;
  }

  function parentEntityNode(): QueryNode {
    return nodeOf([attr('name', 'account')]);
  }

  const parentBased = [
    { name: 'attribute name', missing: "'nope' is not a valid attribute.", create: (service: any) => new AttributeNameWithParentEntityServerValidatorService(service) },
    { name: 'link-entity to', missing: "'nope' is not a column of account.", create: (service: any) => new ToAttributeLinkEntityServerValidatorService(service) }
  ];

  for (const { name, missing, create } of parentBased) {
    describe(name, () => {
      function validatorFor(load: () => Observable<unknown>, value: string) {
        const attribute = attr('x', value);
        attribute.parentNode = nodeOf([attribute], parentEntityNode());
        return { attribute, results: collect(create(attributeService(load)).validate(attribute)) };
      }

      it('checks again on changes$ and gives the real result', () => {
        const { load, calls } = flaky(columns, 1);
        const { results } = validatorFor(load, 'name');
        expect(results.map(r => r.errors)).toEqual([[COULD_NOT_CHECK]]);

        changes$.next();

        expect(calls()).toBe(2);
        expect(results[results.length - 1]).toEqual(VALID_RESULT);
      });

      it('gives the real error when the second load shows the column is missing', () => {
        const { load } = flaky(columns, 1);
        const { results } = validatorFor(load, 'nope');
        changes$.next();
        expect(results[results.length - 1].errors).toEqual([missing]);
      });

      it('says could not check again and waits for the next changes$ when the retry fails', () => {
        const { load, calls } = flaky(columns, 2);
        const { results } = validatorFor(load, 'name');

        changes$.next();
        expect(results.map(r => r.errors)).toEqual([[COULD_NOT_CHECK], [COULD_NOT_CHECK]]);
        expect(calls()).toBe(2);

        changes$.next();
        expect(calls()).toBe(3);
        expect(results[results.length - 1]).toEqual(VALID_RESULT);
      });

      it('does not ask again on changes$ while the check is fine', () => {
        const { load, calls } = flaky(columns, 0);
        validatorFor(load, 'name');
        changes$.next();
        changes$.next();
        expect(calls()).toBe(1);
      });

      it('checks a changed value right away while waiting', () => {
        const { load } = flaky(columns, 1);
        const { attribute, results } = validatorFor(load, 'nope');
        attribute.value$.next('name');
        expect(results[results.length - 1].isValid).toBe(true);
      });
    });
  }

  describe('link-entity from', () => {
    function validatorFor(load: () => Observable<unknown>, value: string) {
      const attribute = attr('from', value);
      attribute.parentNode = nodeOf([attr(AttributeNames.linkEntity, 'contact'), attribute]);
      return { attribute, results: collect(new FromAttributeLinkEntityServerValidatorService(attributeService(load)).validate(attribute)) };
    }

    it('checks again on changes$ and gives the real result', () => {
      const { load, calls } = flaky(columns, 1);
      const { results } = validatorFor(load, 'name');
      expect(results.map(r => r.errors)).toEqual([[COULD_NOT_CHECK]]);
      changes$.next();
      expect(calls()).toBe(2);
      expect(results[results.length - 1]).toEqual(VALID_RESULT);
    });

    it('says could not check again when the retry fails, then recovers on the next changes$', () => {
      const { load } = flaky(columns, 2);
      const { results } = validatorFor(load, 'nope');
      changes$.next();
      expect(results.map(r => r.errors)).toEqual([[COULD_NOT_CHECK], [COULD_NOT_CHECK]]);
      changes$.next();
      expect(results[results.length - 1].errors).toEqual(["'nope' is not a column of contact."]);
    });

    it('checks a changed value right away while waiting', () => {
      const { load } = flaky(columns, 1);
      const { attribute, results } = validatorFor(load, 'nope');
      attribute.value$.next('name');
      expect(results[results.length - 1].isValid).toBe(true);
    });
  });

  describe('entity name', () => {
    const entities = [{ logicalName: 'account' }];

    function validatorFor(load: () => Observable<unknown>, value: string) {
      const service = { changes$, hasActiveEnvironment: true, getEntities: load } as any;
      const attribute = attr('name', value);
      return { attribute, results: collect(new EntityNameServerValidatorService(service).validate(attribute)) };
    }

    it('checks again on changes$ and gives the real result', () => {
      const { load, calls } = flaky(entities, 1);
      const { results } = validatorFor(load, 'account');
      expect(results.map(r => r.errors)).toEqual([[COULD_NOT_CHECK]]);
      changes$.next();
      expect(calls()).toBe(2);
      expect(results[results.length - 1]).toEqual(VALID_RESULT);
    });

    it('says could not check again when the retry fails and waits', () => {
      const { load, calls } = flaky(entities, 2);
      const { results } = validatorFor(load, 'nope');
      changes$.next();
      expect(results.map(r => r.errors)).toEqual([[COULD_NOT_CHECK], [COULD_NOT_CHECK]]);
      expect(calls()).toBe(2);
      changes$.next();
      expect(results[results.length - 1].errors).toEqual(["Entity 'nope' not found."]);
    });

    it('reacts to an edited name after the failure', () => {
      const { load } = flaky(entities, 1);
      const { attribute, results } = validatorFor(load, 'nope');
      attribute.value$.next('account');
      expect(results[results.length - 1]).toEqual(VALID_RESULT);
    });
  });
});
