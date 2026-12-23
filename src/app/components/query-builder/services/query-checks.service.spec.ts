/** When the checks of the query run and when they can be read. The rules themselves are in the parity cases. */
import { TestBed } from '@angular/core/testing';
import { HlmDialogService } from '@spartan-ng/helm/dialog';
import { of } from 'rxjs';
import { CacheStorageService } from 'src/app/services/data-sorage/cache-storage.service';
import { validEntityMetadata$ } from '../control-panel/query-forms/helpers/entity-metadata';
import { AttributeData } from '../models/constants/attribute-data';
import { QueryNodeData } from '../models/constants/query-node-data';
import { BuilderDriver, DriverOptions } from '../parity/builder-driver';
import { account, attribute, contactLink } from '../parity/cases/case-xml';
import { NodePath } from '../parity/case-types';
import { QueryTreeButtonBlockComponent } from '../query-tree-button-block/query-tree-button-block.component';
import { EditorTextService } from './editor-text.service';
import { EntityNameState, QueryChecksService } from './query-checks.service';
import { QueryActionsService } from './shortcuts/query-actions.service';
import { UnparsedEditsService } from './unparsed-edits.service';
import { FakeDialogService, registerFakeEditor } from './unparsed-edits-testing';
import { XmlExecutorService } from './xml-executor.service';
import { changeState } from '../core/command';
import { createNode } from '../core/model-node';
import { insert } from '../core/tree-operations';
import { QueryStore } from '../store/query-store';
import { TestNode, testQuery } from './query-testing';

const QUERY = account(attribute('name="name"') + contactLink('', attribute('name="fullname"')));

const read = () => new Promise<void>(resolve => queueMicrotask(resolve));

function start(xml: string, options?: DriverOptions) {
  const driver = BuilderDriver.start(options);
  expect(driver.load(xml).errors).toEqual([]);
  driver.settle();
  const checks = TestBed.inject(QueryChecksService);
  const nodeTree = testQuery();
  const node = (path: NodePath): TestNode => driver.node(path);
  return { driver, checks, nodeTree, node };
}

describe('QueryChecksService', () => {
  describe('the passes of the validation', () => {
    function counted(xml: string) {
      const started = start(xml);
      let results = 0;
      started.checks.checks$.subscribe(() => results++);
      results = 0;
      return { ...started, results: () => results };
    }

    it('runs none when a node is closed or opened', async () => {
      const { nodeTree, node, results } = counted(QUERY);

      nodeTree.toggleNode(node('entity/link-entity'));
      await read();
      nodeTree.collapseAll();
      await read();
      nodeTree.expandAll();
      await read();

      expect(results()).toBe(0);
    });

    it('runs one for a filter added with its condition', async () => {
      const { nodeTree, node, results } = counted(QUERY);

      nodeTree.addNode(QueryNodeData.Filter.NodeName, node('entity'));
      await read();

      expect(node('entity/filter/condition')).toBeDefined();
      expect(results()).toBe(1);
    });

    it('runs one for a change, and one more for the answer of a list', async () => {
      const { driver, node, results } = counted(account(attribute('name="name"')));
      driver.apply({ server: { columns: 'wait' } });

      node('entity').setAttribute(AttributeData.Entity.Name, 'contact');
      await read();
      expect(results()).toBe(1);

      driver.apply({ server: {} });
      expect(results()).toBe(2);
    });
  });

  describe('a node that was just added', () => {
    it('says nothing until it is checked', async () => {
      const { checks, node } = start(QUERY);
      const said: string[][] = [];
      checks.nodeErrors$('added').subscribe(errors => said.push(errors.map(error => error.message)));
      expect(said).toEqual([]);

      TestBed.inject(QueryStore).dispatch(state =>
        ({ state: changeState(state, { tree: insert(state.tree, node('entity').id, createNode('added', 'attribute')) }) }));
      await read();

      expect(said).toEqual([[`Attribute 'name' is required.`]]);
    });
  });

  describe('a turned-off node', () => {
    it('does not keep Execute off while its list is awaited', () => {
      const driver = BuilderDriver.start({ server: { columns: 'wait' } });
      driver.load(account('<!-- off: <attribute name="name" /> -->'));
      driver.settle();

      const checks = TestBed.inject(QueryChecksService).current()!;

      expect([...checks.byNode.get(driver.node('entity/attribute').id)!.checkingFields]).not.toEqual([]);
      expect(checks.canExecute).toBe(true);
    });
  });

  describe('the name of an entity and its verdict', () => {
    it('come from one query, so that the columns of a wrong name are never asked for', async () => {
      const { checks, node } = start(account());
      const loaded: string[] = [];
      validEntityMetadata$(checks, node('entity').id, { load: name => of(loaded.push(name)), empty: 0, retryOn$: of() }).subscribe();

      for (const name of ['accoun', 'contact']) {
        node('entity').setAttribute(AttributeData.Entity.Name, name);
        await read();
      }

      expect(loaded).toEqual(['account', 'contact']);
    });

    it('say nothing before the first answer, and "not valid" without an error while they are checked again', () => {
      const driver = BuilderDriver.start({ server: { entities: 'wait' } });
      driver.load(account());
      const states: EntityNameState[] = [];
      TestBed.inject(QueryChecksService).entityName$(driver.node('entity').id).subscribe(state => states.push(state));
      expect(states).toEqual([]);

      driver.apply({ server: {} });
      driver.apply({ server: { entities: 'wait' } });
      driver.apply({ reload: true });
      driver.apply({ server: {} });

      const valid = { name: 'account', isValid: true, couldNotCheck: false };
      expect(states).toEqual([valid, { ...valid, isValid: false }, valid]);
    });
  });

  describe('Execute right after a change', () => {
    function withButton() {
      const started = start(account());
      const execute = vi.spyOn(TestBed.inject(XmlExecutorService), 'execute').mockReturnValue(undefined);
      const button = TestBed.createComponent(QueryTreeButtonBlockComponent);
      button.detectChanges();
      const showHint = vi.spyOn(button.componentInstance, 'showHint').mockReturnValue(undefined);
      const name = (value: string) => started.node('entity').setAttribute(AttributeData.Entity.Name, value);
      return { ...started, component: button.componentInstance, execute, showHint, name };
    }

    it('decides a click by the query of that moment', () => {
      const { component, execute, showHint, name } = withButton();

      name('nosuch');
      component.onExecuteClick();
      expect(execute).not.toHaveBeenCalled();
      expect(showHint).toHaveBeenCalledTimes(1);

      name('contact');
      component.onExecuteClick();
      expect(execute).toHaveBeenCalledTimes(1);
    });

    it('decides the Execute key the same way', () => {
      const { execute, name } = withButton();
      const press = () => TestBed.inject(QueryActionsService).get('execute')!.run();

      name('nosuch');
      expect(press()).toEqual(expect.objectContaining({ muted: true }));
      expect(execute).not.toHaveBeenCalled();

      name('contact');
      expect(press()).toEqual({ text: 'Execute' });
      expect(execute).toHaveBeenCalledTimes(1);
    });
  });

  describe('Parse and execute', () => {
    async function parseAndExecute(before: ReturnType<typeof start>['driver'], dialog: FakeDialogService, parsed: string) {
      const editorText = TestBed.inject(EditorTextService);
      const execute =vi.spyOn(TestBed.inject(XmlExecutorService), 'execute').mockReturnValue(undefined);
      editorText.giveTreeText('<fetch />');
      editorText.publish('<fetch />');
      const { editor } = registerFakeEditor(TestBed.inject(UnparsedEditsService), editorText);
      editor.parse.mockImplementation(() => {
        before.load(parsed);
        return { success: true, errors: [] };
      });
      editorText.publish('<fetch top="3" />');

      const button = TestBed.createComponent(QueryTreeButtonBlockComponent);
      const showHint = vi.spyOn(button.componentInstance, 'showHint').mockReturnValue(undefined);
      button.componentInstance.onExecuteClick();
      dialog.answer('parse');
      await vi.waitFor(() => expect(editor.parse).toHaveBeenCalled());

      return { execute, showHint };
    }

    function withDialog(options: DriverOptions = {}) {
      const dialog = new FakeDialogService();
      const started = start(account(), { ...options, providers: [{ provide: HlmDialogService, useValue: dialog }] });
      return { ...started, dialog };
    }

    it('does not decide by the query of before Parse', async () => {
      const { driver, dialog } = withDialog();

      const { execute, showHint } = await parseAndExecute(driver, dialog, account(attribute('name="nosuch"')));
      driver.settle();

      await vi.waitFor(() => expect(showHint).toHaveBeenCalledTimes(1));
      expect(execute).not.toHaveBeenCalled();
    });

    // The old "Could not check" is in the result until the new answer is there
    it('waits for a list that failed before and is asked for again', async () => {
      const { driver, dialog } = withDialog({ server: { columns: 'fail' } });
      driver.load(account(attribute('name="name"')));
      driver.load(account());
      driver.apply({ server: { columns: 'wait' } });

      const { execute, showHint } = await parseAndExecute(driver, dialog, account(attribute('name="name"')));
      expect(execute).not.toHaveBeenCalled();
      expect(showHint).not.toHaveBeenCalled();

      driver.apply({ server: {} });

      expect(execute).toHaveBeenCalledTimes(1);
      expect(showHint).not.toHaveBeenCalled();
    });
  });

  describe('Reload', () => {
    it('closes Execute until the lists are there again', () => {
      const { driver } = start(QUERY);
      driver.apply({ server: { columns: 'wait' } });
      expect(driver.canExecute()).toBe(true);

      TestBed.inject(CacheStorageService).reload();
      driver.settle();

      expect(driver.canExecute()).toBe(false);
    });
  });
});
