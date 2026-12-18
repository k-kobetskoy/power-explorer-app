import { BehaviorSubject, Observable, Subject, of, throwError } from 'rxjs';
import { NodeAttribute } from '../../../../models/node-attribute';
import { ValidationResult } from '../../../../models/validation-result';
import { EntityEntityService } from '../../../entity-services/entity-entity.service';
import { EntityNameServerValidatorService } from './entity-name-server-validator.service';

describe('EntityNameServerValidatorService', () => {
  const changes$ = new Subject<void>();
  let loads: Array<() => Observable<any>>;
  let results: ValidationResult[];
  let value$: BehaviorSubject<string>;

  function setup(...responses: Array<() => Observable<any>>): void {
    loads = responses;
    let call = 0;
    const service = {
      changes$,
      hasActiveEnvironment: true,
      getEntities: () => loads[Math.min(call++, loads.length - 1)]()
    } as unknown as EntityEntityService;
    value$ = new BehaviorSubject<string>('account');
    results = [];
    new EntityNameServerValidatorService(service)
      .validate({ value$ } as unknown as NodeAttribute)
      .subscribe(r => results.push(r));
  }

  const last = () => results[results.length - 1];

  it('re-checks a changed name after the entity list failed', () => {
    setup(() => throwError(() => new Error('boom')));
    expect(last().errors[0]).toContain('Could not check');
    value$.next('contact');
    expect(last().errors[0]).toContain('Could not check');
    expect(results.length).toBeGreaterThan(1);
  });

  it('becomes valid when the list loads after changes$ fired', () => {
    setup(() => throwError(() => new Error('boom')), () => of([{ logicalName: 'account' }]));
    expect(last().isValid).toBeFalse();
    changes$.next();
    expect(last().isValid).toBeTrue();
  });

  it('drops the previous verdict while the list of a new environment loads', () => {
    // The real list stream follows the environment itself: one subscription, a new list per environment
    const list$ = new BehaviorSubject<any>([{ logicalName: 'account' }]);
    setup(() => list$);
    expect(last().isValid).toBeTrue();
    changes$.next();
    expect(last()).toEqual({ isValid: false, errors: [] });
    list$.next([{ logicalName: 'contact' }]);
    expect(last().errors[0]).toContain("'account' not found");
  });
});
