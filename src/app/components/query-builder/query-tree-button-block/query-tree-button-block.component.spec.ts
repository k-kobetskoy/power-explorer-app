import type { MockedObject } from 'vitest';
import { TestBed, fakeAsync, flushMicrotasks, tick } from '@angular/core/testing';
import { HlmDialogService } from '@spartan-ng/helm/dialog';
import { BehaviorSubject, NEVER, Observable, Subject, of } from 'rxjs';
import { SkipValidationService } from '../services/skip-validation.service';
import { QueryNode } from '../models/query-node';
import { EditorTextService } from '../services/editor-text.service';
import { SkipValidationExecuteSourceService } from 'src/app/services/skip-validation-execute-source.service';
import { FORM_WRITES_SETTLE_MS, NAMES_CHECK_LIMIT_MS, QueryTreeButtonBlockComponent, XmlRequestEvent } from './query-tree-button-block.component';
import { QueryActionsService } from '../services/shortcuts/query-actions.service';
import { SHORTCUT_KEYS_STORAGE_KEY, ShortcutKeysService } from '../services/shortcuts/shortcut-keys.service';
import { ATTRIBUTE_WRITE_DEBOUNCE_MS } from '../control-panel/query-forms/helpers/attribute-binding';
import { UnparsedEditsService } from '../services/unparsed-edits.service';
import { FakeDialogService, registerFakeEditor } from '../services/unparsed-edits-testing';
import { XmlExecutorService } from '../services/xml-executor.service';
import { NodeTreeService } from '../services/node-tree.service';
import { QueryRenderService } from '../services/query-render.service';
import { provideQueryBuilderTesting } from '../services/query-builder-test-providers';
import { QueryChecks, QueryChecksService } from '../services/query-checks.service';
import { NodeErrors } from '../models/node-errors';

describe('QueryTreeButtonBlockComponent', () => {
  beforeEach(() => localStorage.removeItem('power-explorer.skip-validation-execute-source'));
  afterEach(() => localStorage.removeItem('power-explorer.skip-validation-execute-source'));

  const verdict = (canExecute: boolean, ...errors: string[]) =>
    ({ canExecute, retrying: false, problems: errors.map(message => ({ message })) }) as unknown as QueryChecks;
  const invalid = verdict(false, 'Entity name is required');
  const valid = verdict(true);

  /** The checks as the test decides them. `validation$` is what the button reads, `errors$` what its hint lists. */
  const fakeChecks = (validation$: Observable<QueryChecks>, current: () => QueryChecks | null, errors$: Observable<NodeErrors[]> = of([])) =>
    ({ checks$: validation$, executeErrors$: errors$, current }) as unknown as QueryChecksService;

  function create(options: { validation?: QueryChecks, entity?: boolean } = {}) {
    const entityNode = {} as QueryNode;
    const executor = {
      execute: vi.fn().mockName('XmlExecutorService.execute'),
      executeText: vi.fn().mockName('XmlExecutorService.executeText')
    } as unknown as MockedObject<XmlExecutorService>;
    const render = {
      renderXmlRequest: vi.fn().mockName('QueryRenderService.renderXmlRequest')
    } as unknown as MockedObject<QueryRenderService>;
    render.renderXmlRequest.mockReturnValue('<fetch />');
    const checks = fakeChecks(options.validation ? of(options.validation) : NEVER, () => options.validation ?? null);
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [{ provide: QueryChecksService, useValue: checks }] });
    const tree = {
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

    expect(executor.execute).toHaveBeenCalledExactlyOnceWith('<fetch />', entityNode);
    expect(emitted).toEqual([{ xml: '<fetch />', entityNode }]);
  });

  it('opens Execute for a valid query and closes it while the validation has not answered', () => {
    expect(create({ validation: valid }).last()).toBe(true);
    expect(create().last()).toBe(false);
  });

  it('closes Execute for a query with a validation error', () => {
    expect(create({ validation: invalid }).last()).toBe(false);
  });

  it('opens Execute for a query with a validation error once "Skip validation" is on, and closes it when off', () => {
    const { component, last } = create({ validation: invalid });

    component.skipValidationControl.setValue(true);
    expect(last()).toBe(true);

    component.skipValidationControl.setValue(false);
    expect(last()).toBe(false);
  });

  it('still needs an entity to execute, with "Skip validation" on', () => {
    const { component, last } = create({ validation: invalid, entity: false });

    component.skipValidationControl.setValue(true);

    expect(last()).toBe(false);
  });

  it('writes the switch to the service and starts with it off', () => {
    const { component, skipValidation } = create({ validation: invalid });

    expect(component.skipValidationControl.value).toBe(false);
    expect(skipValidation.value).toBe(false);

    component.skipValidationControl.setValue(true);

    expect(skipValidation.value).toBe(true);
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

      expect(executor.executeText).toHaveBeenCalledExactlyOnceWith(XML);
      expect(executor.execute).not.toHaveBeenCalled();
      expect(render.renderXmlRequest).not.toHaveBeenCalled();
      expect(emitted).toEqual([{ xml: XML, entityNode: null }]);
    });

    it('opens Execute for a non-empty text with an invalid tree and no entity, and closes it for an empty text', () => {
      const { component, executeSource, editorText, last } = create({ validation: invalid, entity: false });
      executeSource.setSource('editor');
      component.skipValidationControl.setValue(true);
      expect(last()).toBe(false);

      editorText.publish(XML);
      expect(last()).toBe(true);

      editorText.publish('  \n ');
      expect(last()).toBe(false);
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

      expect(executor.execute).toHaveBeenCalledExactlyOnceWith('<fetch />', entityNode);
      expect(executor.executeText).not.toHaveBeenCalled();
    });

    it('keeps Execute closed for an invalid tree while Skip validation is off, whatever the text says', () => {
      const { executeSource, editorText, last } = create({ validation: invalid });
      executeSource.setSource('editor');
      editorText.publish(XML);

      expect(last()).toBe(false);
    });
  });

  describe('rendered with the real tree', () => {
    function render() {
      TestBed.configureTestingModule({ imports: [QueryTreeButtonBlockComponent], providers: provideQueryBuilderTesting() });
      const executor = TestBed.inject(XmlExecutorService);
      vi.spyOn(executor, 'execute').mockReturnValue(undefined);
      const tree = TestBed.inject(NodeTreeService);
      const fixture = TestBed.createComponent(QueryTreeButtonBlockComponent);
      fixture.detectChanges();
      const button = (fixture.nativeElement as HTMLElement).querySelector('button.execute-button') as HTMLButtonElement;
      return { fixture, button, executor, tree };
    }

    it('keeps the button open to hover, focus and click while the query is not valid, and says why', () => {
      const { fixture, button } = render();

      expect(button.hasAttribute('disabled')).toBe(false);
      expect(button.getAttribute('aria-disabled')).toBe('true');
      expect(button.getAttribute('aria-description')).toContain('Fix 1 error to run the query');
      expect(button.getAttribute('aria-description')).toContain('Entity name is required');
      fixture.destroy();
    });

    it('runs nothing on a click while the query is not valid, and shows the reason', () => {
      const { fixture, button, executor } = render();
      const component = fixture.componentInstance;
      const showHint = vi.spyOn(component, 'showHint').mockReturnValue(undefined);

      button.click();

      expect(executor.execute).not.toHaveBeenCalled();
      expect(showHint).toHaveBeenCalledTimes(1);
      fixture.destroy();
    });

    describe('the Execute key (PER-126)', () => {
      beforeEach(() => localStorage.removeItem(SHORTCUT_KEYS_STORAGE_KEY));
      afterEach(() => localStorage.removeItem(SHORTCUT_KEYS_STORAGE_KEY));

      let form: HTMLElement;
      let field: HTMLInputElement;

      beforeEach(() => {
        form = document.createElement('app-control-panel');
        field = document.createElement('input');
        form.appendChild(field);
        document.body.appendChild(form);
      });

      afterEach(() => form.remove());

      function pressExecute() {
        return TestBed.inject(QueryActionsService).get('execute')!.run();
      }

      it('runs the same code as a click, and at once when no field of the form has the focus', () => {
        const { fixture, executor, tree } = render();
        vi.spyOn(TestBed.inject(QueryRenderService), 'renderXmlRequest').mockReturnValue('<fetch />');
        TestBed.inject(SkipValidationService).set(true);
        const onClick = vi.spyOn(fixture.componentInstance, 'onExecuteClick');

        const outcome = pressExecute();

        expect(outcome).toEqual({ text: 'Execute' });
        expect(onClick).toHaveBeenCalledTimes(1);
        expect(executor.execute).toHaveBeenCalledExactlyOnceWith('<fetch />', tree.getNodeTree().value.root.next);
        fixture.destroy();
      });

      it('tells why Execute is off, without opening the tooltip that the key cannot close', () => {
        const { fixture, executor } = render();
        const showHint = vi.spyOn(fixture.componentInstance, 'showHint').mockReturnValue(undefined);

        const outcome = pressExecute();

        expect(outcome).toEqual({ text: 'Execute is off. Fix 1 error to run the query', muted: true });
        expect(executor.execute).not.toHaveBeenCalled();
        expect(showHint).not.toHaveBeenCalled();
        fixture.destroy();
      });

      it('leaves the field first, as a click does, so the field applies its text, and runs after that', fakeAsync(() => {
        const { fixture, executor } = render();
        vi.spyOn(TestBed.inject(QueryRenderService), 'renderXmlRequest').mockReturnValue('<fetch />');
        // The text of the field is what makes the query runnable, and it applies when the field is left
        field.addEventListener('blur', () => TestBed.inject(SkipValidationService).set(true));
        field.focus();

        const outcome = pressExecute() as Promise<unknown>;

        expect(document.activeElement).not.toBe(field);
        expect(executor.execute).not.toHaveBeenCalled();

        tick(FORM_WRITES_SETTLE_MS);
        flushMicrotasks();
        expect(executor.execute).toHaveBeenCalledTimes(1);
        let result: unknown;
        void outcome.then(value => result = value);
        flushMicrotasks();
        expect(result).toEqual({ text: 'Execute' });
        fixture.destroy();
      }));

      it('waits for the fields that write to the query after a short delay', () => {
        expect(FORM_WRITES_SETTLE_MS).toBeGreaterThan(ATTRIBUTE_WRITE_DEBOUNCE_MS);
      });

      it('puts the focus back on the field when the query is still not valid', fakeAsync(() => {
        const { fixture, executor } = render();
        field.focus();

        const outcome = pressExecute() as Promise<unknown>;
        tick(FORM_WRITES_SETTLE_MS);
        flushMicrotasks();

        expect(executor.execute).not.toHaveBeenCalled();
        expect(document.activeElement).toBe(field);
        let result: any;
        void outcome.then(value => result = value);
        flushMicrotasks();
        expect(result.muted).toBe(true);
        fixture.destroy();
      }));

      it('does not take the focus from a field outside the form', () => {
        const { fixture } = render();
        const outside = document.createElement('input');
        document.body.appendChild(outside);
        outside.focus();

        pressExecute();

        expect(document.activeElement).toBe(outside);
        outside.remove();
        fixture.destroy();
      });

      it('shows the keys in the tooltip of an open button', () => {
        const { fixture } = render();

        let tip = '';
        fixture.componentInstance.executeKeysTip$.subscribe(text => tip = text);
        expect(tip).toMatch(/^Execute \((Ctrl|Cmd)\+Enter\)$/);
        fixture.destroy();
      });

      it('follows the key of Execute in the tooltip, and shows only the name when it has none', () => {
        const { fixture } = render();
        const keys = TestBed.inject(ShortcutKeysService);
        const tips: string[] = [];
        fixture.componentInstance.executeKeysTip$.subscribe(text => tips.push(text));

        keys.assign('execute', 0, 'Mod+J');
        expect(tips.at(-1)).toMatch(/^Execute \((Ctrl|Cmd)\+J\)$/);

        keys.remove('execute', 'Mod+J');
        expect(tips.at(-1)).toBe('Execute');
        fixture.destroy();
      });

      it('stops offering the key when the button is gone', () => {
        const { fixture } = render();

        fixture.destroy();

        expect(TestBed.inject(QueryActionsService).get('execute')).toBeUndefined();
      });
    });

    it('reads the state of the click, not what was last drawn', () => {
      const { fixture, executor, tree } = render();
      const component = fixture.componentInstance;
      vi.spyOn(component, 'showHint').mockReturnValue(undefined);
      vi.spyOn(TestBed.inject(QueryRenderService), 'renderXmlRequest').mockReturnValue('<fetch />');

      // Drawn as off: no change detection ran since the switch
      TestBed.inject(SkipValidationService).set(true);
      component.onExecuteClick();

      expect(executor.execute).toHaveBeenCalledExactlyOnceWith('<fetch />', tree.getNodeTree().value.root.next);
      fixture.destroy();
    });
  });

  // PER-121: Execute with text in the editor that the tree does not have
  describe('with unparsed edits in the editor', () => {
    const TREE_XML = '<fetch />';
    const EDITED_XML = '<fetch top="3" />';

    let dialog: FakeDialogService;
    let validation$: BehaviorSubject<QueryChecks>;
    let errorGroups$: BehaviorSubject<NodeErrors[]>;
    let editor: ReturnType<typeof registerFakeEditor>['editor'];

    function createWithEdits() {
      dialog = new FakeDialogService();
      validation$ = new BehaviorSubject(valid);
      errorGroups$ = new BehaviorSubject<NodeErrors[]>([]);
      const checks = fakeChecks(validation$, () => validation$.value, errorGroups$);
      TestBed.configureTestingModule({
        providers: [...provideQueryBuilderTesting(), { provide: HlmDialogService, useValue: dialog }, { provide: QueryChecksService, useValue: checks }]
      });
      const entityNode = {} as QueryNode;
      const executor = {
        execute: vi.fn().mockName('XmlExecutorService.execute'),
        executeText: vi.fn().mockName('XmlExecutorService.executeText')
      } as unknown as MockedObject<XmlExecutorService>;
      const render = {
        renderXmlRequest: vi.fn().mockName('QueryRenderService.renderXmlRequest')
      } as unknown as MockedObject<QueryRenderService>;
      render.renderXmlRequest.mockReturnValue(TREE_XML);
      const nodeTree = new BehaviorSubject({ root: { next: entityNode } });
      const tree = { treeChanged$: new Subject<void>(), getNodeTree: () => nodeTree };
      const skipValidation = TestBed.inject(SkipValidationService);
      const editorText = TestBed.inject(EditorTextService);
      const realTree = TestBed.inject(NodeTreeService);
      realTree.xmlRequest$.next(TREE_XML);
      editorText.publish(TREE_XML);
      editor = registerFakeEditor(TestBed.inject(UnparsedEditsService), editorText, realTree).editor;

      const component = TestBed.runInInjectionContext(() => new QueryTreeButtonBlockComponent(tree as unknown as NodeTreeService, executor, render, skipValidation));
      component.ngOnInit();
      const showHint = vi.spyOn(component, 'showHint').mockReturnValue(undefined);
      editorText.publish(EDITED_XML);

      return { component, executor, render, showHint, skipValidation, editorText, nodeTree, treeChanged$: tree.treeChanged$, executeSource: TestBed.inject(SkipValidationExecuteSourceService) };
    }

    /** Parse replaces the tree: until the names are checked the query is not valid, with no error to list. */
    function parseStartsChecking(): void {
      editor.parse.mockImplementation(() => {
        validation$.next(verdict(false));
        errorGroups$.next([]);
        return { success: true, errors: [] };
      });
    }

    it('executes the tree at once when the editor has no edits', () => {
      const { component, executor, editorText } = createWithEdits();
      editorText.publish(TREE_XML);

      component.onExecuteClick();

      expect(executor.execute).toHaveBeenCalledTimes(1);
      expect(dialog.questions).toEqual([]);
    });

    it('asks first, and runs nothing before the answer', () => {
      const { component, executor } = createWithEdits();

      component.onExecuteClick();

      expect(dialog.questions).toEqual([{ reason: 'execute' }]);
      expect(executor.execute).not.toHaveBeenCalled();
    });

    it('runs the tree after Discard, with the editor showing the tree again', fakeAsync(() => {
      const { component, executor } = createWithEdits();

      component.onExecuteClick();
      dialog.answer('discard');
      flushMicrotasks();

      expect(editor.showTree).toHaveBeenCalledTimes(1);
      expect(executor.execute).toHaveBeenCalledTimes(1);
    }));

    it('runs nothing after Cancel, and the text stays', fakeAsync(() => {
      const { component, executor, editorText } = createWithEdits();

      component.onExecuteClick();
      dialog.answer('cancel');
      flushMicrotasks();

      expect(executor.execute).not.toHaveBeenCalled();
      expect(editor.showTree).not.toHaveBeenCalled();
      expect(editorText.text).toBe(EDITED_XML);
    }));

    it('runs the parsed query once the names are checked', fakeAsync(() => {
      const { component, executor, showHint } = createWithEdits();
      parseStartsChecking();

      component.onExecuteClick();
      dialog.answer('parse');
      flushMicrotasks();
      expect(editor.parse).toHaveBeenCalledExactlyOnceWith({ queryNotRun: true });
      expect(executor.execute).not.toHaveBeenCalled();

      validation$.next(valid);

      expect(executor.execute).toHaveBeenCalledTimes(1);
      expect(showHint).not.toHaveBeenCalled();
    }));

    it('does not run a parsed query that is not valid, and opens the reason', fakeAsync(() => {
      const { component, executor, showHint } = createWithEdits();
      parseStartsChecking();

      component.onExecuteClick();
      dialog.answer('parse');
      flushMicrotasks();
      errorGroups$.next([{ node: null, label: '', errors: [{ message: 'Entity name is required', field: '', afterLeave: false }] }]);
      validation$.next(invalid);

      expect(executor.execute).not.toHaveBeenCalled();
      expect(showHint).toHaveBeenCalledTimes(1);
    }));

    it('shows a spinner after 200 ms of waiting, and not for a shorter wait', fakeAsync(() => {
      const { component } = createWithEdits();
      const shown: boolean[] = [];
      component.showSpinner$.subscribe(value => shown.push(value));
      parseStartsChecking();

      component.onExecuteClick();
      dialog.answer('parse');
      flushMicrotasks();
      tick(199);
      expect(shown[shown.length - 1]).toBe(false);
      tick(1);
      expect(shown[shown.length - 1]).toBe(true);

      validation$.next(valid);
      expect(shown[shown.length - 1]).toBe(false);
    }));

    it('gives up after 10 seconds without running, and opens the reason', fakeAsync(() => {
      const { component, executor, showHint } = createWithEdits();
      parseStartsChecking();

      component.onExecuteClick();
      dialog.answer('parse');
      flushMicrotasks();
      tick(NAMES_CHECK_LIMIT_MS - 1);
      expect(showHint).not.toHaveBeenCalled();
      tick(1);
      validation$.next(valid);

      expect(showHint).toHaveBeenCalledTimes(1);
      expect(executor.execute).not.toHaveBeenCalled();
    }));

    it('stops waiting when the editor text changes', fakeAsync(() => {
      const { component, executor, editorText } = createWithEdits();
      parseStartsChecking();

      component.onExecuteClick();
      dialog.answer('parse');
      flushMicrotasks();
      editorText.publish('<fetch top="4" />');
      validation$.next(valid);

      expect(executor.execute).not.toHaveBeenCalled();
      tick(NAMES_CHECK_LIMIT_MS);
    }));

    it('stops waiting when the tree changes', fakeAsync(() => {
      const { component, executor, treeChanged$ } = createWithEdits();
      parseStartsChecking();

      component.onExecuteClick();
      dialog.answer('parse');
      flushMicrotasks();
      treeChanged$.next();
      validation$.next(valid);

      expect(executor.execute).not.toHaveBeenCalled();
      tick(NAMES_CHECK_LIMIT_MS);
    }));

    it('runs a parsed query without waiting when Skip validation is on', fakeAsync(() => {
      const { component, executor, skipValidation } = createWithEdits();
      skipValidation.set(true);
      parseStartsChecking();

      component.onExecuteClick();
      dialog.answer('parse');
      flushMicrotasks();

      expect(executor.execute).toHaveBeenCalledTimes(1);
    }));

    it('runs nothing when the edits do not parse', fakeAsync(() => {
      const { component, executor } = createWithEdits();
      editor.parse.mockReturnValue({ success: false, errors: ['Line 1: x'], errorPosition: 0 });

      component.onExecuteClick();
      dialog.answer('parse');
      flushMicrotasks();
      tick();

      expect(executor.execute).not.toHaveBeenCalled();
    }));

    it('runs the editor text without a question when Skip validation runs it', () => {
      const { component, executor, skipValidation, executeSource } = createWithEdits();
      skipValidation.set(true);
      executeSource.setSource('editor');

      component.onExecuteClick();

      expect(dialog.questions).toEqual([]);
      expect(executor.executeText).toHaveBeenCalledExactlyOnceWith(EDITED_XML);
    });

    it('only shows the reason when Execute is off: no question', () => {
      const { component, executor, showHint } = createWithEdits();
      validation$.next(invalid);

      component.onExecuteClick();

      expect(dialog.questions).toEqual([]);
      expect(executor.execute).not.toHaveBeenCalled();
      expect(showHint).toHaveBeenCalledTimes(1);
    });
  });
});
