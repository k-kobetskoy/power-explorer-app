import { BehaviorSubject, NEVER, of } from 'rxjs';
import { ValidationResult } from '../models/validation-result';
import { SkipValidationService } from '../services/skip-validation.service';
import { QueryNode } from '../models/query-node';
import { QueryTreeButtonBlockComponent } from './query-tree-button-block.component';

describe('QueryTreeButtonBlockComponent', () => {
  const invalid: ValidationResult = { isValid: false, errors: ['Entity name is required'] };
  const valid: ValidationResult = { isValid: true, errors: [] };

  function create(options: { validation?: ValidationResult, entity?: boolean } = {}) {
    const entityNode = {} as QueryNode;
    const executor = jasmine.createSpyObj('XmlExecutorService', ['execute']);
    const render = jasmine.createSpyObj('QueryRenderService', ['renderXmlRequest']);
    render.renderXmlRequest.and.returnValue('<fetch />');
    const tree = {
      validationResult$: options.validation ? of(options.validation) : NEVER,
      getNodeTree: () => new BehaviorSubject({ root: { next: options.entity === false ? null : entityNode } })
    };
    const skipValidation = new SkipValidationService();
    const component = new QueryTreeButtonBlockComponent(tree as any, executor, render, skipValidation);
    component.ngOnInit();
    const canExecute: boolean[] = [];
    component.canExecute$.subscribe(value => canExecute.push(value));

    return { component, executor, entityNode, skipValidation, canExecute, last: () => canExecute[canExecute.length - 1] };
  }

  it('executes the rendered XML once and announces the request', () => {
    const { component, executor, entityNode } = create({ validation: valid });
    const emitted: any[] = [];
    component.executeXmlRequest.subscribe(event => emitted.push(event));

    component.execute();

    expect(executor.execute).toHaveBeenCalledOnceWith('<fetch />', entityNode);
    expect(emitted).toEqual([{ xml: '<fetch />', entityNode }]);
  });

  it('opens Execute for a valid query and closes it while the validation has not answered', () => {
    expect(create({ validation: valid }).last()).toBeTrue();
    expect(create().last()).toBeFalse();
  });

  it('closes Execute for a query with a validation error', () => {
    expect(create({ validation: invalid }).last()).toBeFalse();
  });

  it('opens Execute for a query with a validation error once "Skip validation" is on, and closes it when off', () => {
    const { component, last } = create({ validation: invalid });

    component.skipValidationControl.setValue(true);
    expect(last()).toBeTrue();

    component.skipValidationControl.setValue(false);
    expect(last()).toBeFalse();
  });

  it('still needs an entity to execute, with "Skip validation" on', () => {
    const { component, last } = create({ validation: invalid, entity: false });

    component.skipValidationControl.setValue(true);

    expect(last()).toBeFalse();
  });

  it('writes the switch to the service and starts with it off', () => {
    const { component, skipValidation } = create({ validation: invalid });

    expect(component.skipValidationControl.value).toBeFalse();
    expect(skipValidation.value).toBeFalse();

    component.skipValidationControl.setValue(true);

    expect(skipValidation.value).toBeTrue();
  });
});
