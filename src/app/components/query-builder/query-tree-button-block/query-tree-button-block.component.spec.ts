import { TestBed } from '@angular/core/testing';
import { BehaviorSubject, NEVER, of } from 'rxjs';
import { ValidationResult } from '../models/validation-result';
import { SkipValidationService } from '../services/skip-validation.service';
import { QueryNode } from '../models/query-node';
import { EditorTextService } from '../services/editor-text.service';
import { SkipValidationExecuteSourceService } from 'src/app/services/skip-validation-execute-source.service';
import { QueryTreeButtonBlockComponent, XmlRequestEvent } from './query-tree-button-block.component';
import { XmlExecutorService } from '../services/xml-executor.service';
import { NodeTreeService } from '../services/node-tree.service';
import { QueryRenderService } from '../services/query-render.service';
import { provideQueryBuilderTesting } from '../services/query-builder-test-providers';

describe('QueryTreeButtonBlockComponent', () => {
  beforeEach(() => localStorage.removeItem('power-explorer.skip-validation-execute-source'));
  afterEach(() => localStorage.removeItem('power-explorer.skip-validation-execute-source'));

  const invalid: ValidationResult = { isValid: false, errors: ['Entity name is required'] };
  const valid: ValidationResult = { isValid: true, errors: [] };

  function create(options: { validation?: ValidationResult, entity?: boolean } = {}) {
    const entityNode = {} as QueryNode;
    const executor = jasmine.createSpyObj('XmlExecutorService', ['execute', 'executeText']);
    const render = jasmine.createSpyObj('QueryRenderService', ['renderXmlRequest']);
    render.renderXmlRequest.and.returnValue('<fetch />');
    const tree = {
      validationResult$: options.validation ? of(options.validation) : NEVER,
      errorGroups$: of([]),
      getNodeTree: () => new BehaviorSubject({ root: { next: options.entity === false ? null : entityNode } })
    };
    const skipValidation = new SkipValidationService();
    const executeSource = TestBed.inject(SkipValidationExecuteSourceService);
    const editorText = TestBed.inject(EditorTextService);
    const component = TestBed.runInInjectionContext(() => new QueryTreeButtonBlockComponent(tree as any, executor, render, skipValidation));
    component.ngOnInit();
    const canExecute: boolean[] = [];
    component.canExecute$.subscribe(value => canExecute.push(value));

    return { component, executor, render, entityNode, skipValidation, executeSource, editorText, canExecute, last: () => canExecute[canExecute.length - 1] };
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

  describe('with "Editor text" chosen for Skip validation', () => {
    const XML = '<fetch><entity name="account"><mystery /></entity></fetch>';

    it('executes the editor text as it is: no render, no tree, no change of the editor', () => {
      const { component, executor, render, executeSource, editorText } = create({ validation: invalid });
      const emitted: XmlRequestEvent[] = [];
      component.executeXmlRequest.subscribe(event => emitted.push(event));
      executeSource.setSource('editor');
      editorText.publish(XML);
      component.skipValidationControl.setValue(true);

      component.execute();

      expect(executor.executeText).toHaveBeenCalledOnceWith(XML);
      expect(executor.execute).not.toHaveBeenCalled();
      expect(render.renderXmlRequest).not.toHaveBeenCalled();
      expect(emitted).toEqual([{ xml: XML, entityNode: null }]);
    });

    it('opens Execute for a non-empty text with an invalid tree and no entity, and closes it for an empty text', () => {
      const { component, executeSource, editorText, last } = create({ validation: invalid, entity: false });
      executeSource.setSource('editor');
      component.skipValidationControl.setValue(true);
      expect(last()).toBeFalse();

      editorText.publish(XML);
      expect(last()).toBeTrue();

      editorText.publish('  \n ');
      expect(last()).toBeFalse();
    });

    it('does nothing for an empty text', () => {
      const { component, executor, executeSource } = create({ validation: valid });
      executeSource.setSource('editor');
      component.skipValidationControl.setValue(true);

      component.execute();

      expect(executor.executeText).not.toHaveBeenCalled();
      expect(executor.execute).not.toHaveBeenCalled();
    });

    it('still runs the tree while Skip validation is off', () => {
      const { component, executor, executeSource, editorText, entityNode } = create({ validation: valid });
      executeSource.setSource('editor');
      editorText.publish(XML);

      component.execute();

      expect(executor.execute).toHaveBeenCalledOnceWith('<fetch />', entityNode);
      expect(executor.executeText).not.toHaveBeenCalled();
    });

    it('keeps Execute closed for an invalid tree while Skip validation is off, whatever the text says', () => {
      const { executeSource, editorText, last } = create({ validation: invalid });
      executeSource.setSource('editor');
      editorText.publish(XML);

      expect(last()).toBeFalse();
    });
  });

  describe('rendered with the real tree', () => {
    function render() {
      TestBed.configureTestingModule({ imports: [QueryTreeButtonBlockComponent], providers: provideQueryBuilderTesting() });
      const executor = TestBed.inject(XmlExecutorService);
      spyOn(executor, 'execute');
      const tree = TestBed.inject(NodeTreeService);
      const fixture = TestBed.createComponent(QueryTreeButtonBlockComponent);
      fixture.detectChanges();
      const button = (fixture.nativeElement as HTMLElement).querySelector('button.execute-button') as HTMLButtonElement;
      return { fixture, button, executor, tree };
    }

    it('keeps the button open to hover, focus and click while the query is not valid, and says why', () => {
      const { fixture, button } = render();

      expect(button.hasAttribute('disabled')).toBeFalse();
      expect(button.getAttribute('aria-disabled')).toBe('true');
      expect(button.getAttribute('aria-description')).toContain('Fix 1 error to run the query');
      expect(button.getAttribute('aria-description')).toContain('Entity name is required.');
      fixture.destroy();
    });

    it('runs nothing on a click while the query is not valid, and shows the reason', () => {
      const { fixture, button, executor } = render();
      const component = fixture.componentInstance;
      const showHint = spyOn(component, 'showHint');

      button.click();

      expect(executor.execute).not.toHaveBeenCalled();
      expect(showHint).toHaveBeenCalledTimes(1);
      fixture.destroy();
    });

    it('reads the state of the click, not what was last drawn', () => {
      const { fixture, executor, tree } = render();
      const component = fixture.componentInstance;
      spyOn(component, 'showHint');
      spyOn(TestBed.inject(QueryRenderService), 'renderXmlRequest').and.returnValue('<fetch />');

      // Drawn as off: no change detection ran since the switch
      TestBed.inject(SkipValidationService).set(true);
      component.onExecuteClick();

      expect(executor.execute).toHaveBeenCalledOnceWith('<fetch />', tree.getNodeTree().value.root.next);
      fixture.destroy();
    });
  });
});
