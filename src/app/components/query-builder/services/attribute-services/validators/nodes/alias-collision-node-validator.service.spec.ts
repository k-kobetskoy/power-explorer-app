import { TestBed, fakeAsync, flush, tick } from '@angular/core/testing';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { xml } from '@codemirror/lang-xml';
import { AttributeData } from 'src/app/components/query-builder/models/constants/attribute-data';
import { QueryNode } from 'src/app/components/query-builder/models/query-node';
import { QueryTreeButtonBlockComponent } from 'src/app/components/query-builder/query-tree-button-block/query-tree-button-block.component';
import { NodeTreeService } from '../../../node-tree.service';
import { provideQueryBuilderTesting } from '../../../query-builder-test-providers';
import { SkipValidationService } from '../../../skip-validation.service';
import { ValidationResult } from '../../../validation.service';
import { XmlParseService } from '../../../xml-parsing-services/xml-parse.service';
import { findAliasCollisions } from '../../../query-warnings';

describe('AliasCollisionNodeValidatorService (PER-167)', () => {
  let nodeTree: NodeTreeService;
  let parseService: XmlParseService;
  let view: EditorView;
  let treeResult: ValidationResult;

  const collisionMessage = (name: string) => `The column name '${name}' is used by another attribute; column names must be unique in the query`;
  const aliasMessage = (alias: string) => `The alias '${alias}' is already used by another entity or link-entity`;
  const link = (attributes: string, alias = '', children = '') =>
    `<link-entity name="contact" from="parentcustomerid" to="accountid"${alias ? ` alias="${alias}"` : ''}>${attributes}${children}</link-entity>`;
  const query = (body: string, fetchAttributes = '', entityAttributes = '') =>
    `<fetch${fetchAttributes}><entity name="account"${entityAttributes}>${body}</entity></fetch>`;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: provideQueryBuilderTesting() });
    nodeTree = TestBed.inject(NodeTreeService);
    parseService = TestBed.inject(XmlParseService);
    nodeTree.validationResult$.subscribe(result => treeResult = result);
  });

  afterEach(() => view?.destroy());

  const root = () => nodeTree.getNodeTree().value.root;

  function parse(text: string): QueryNode {
    view?.destroy();
    view = new EditorView({ state: EditorState.create({ doc: text.trim(), extensions: [xml()] }) });
    expect(parseService.parseXmlManually(view).success).toBeTrue();
    return root();
  }

  const nodes = (tag: string) => {
    const result: QueryNode[] = [];
    for (let node = root().next; node; node = node.next) {
      if (node.tagName === tag) result.push(node);
    }
    return result;
  };

  /** The node-level result, subscribed the way the tree does it. */
  function resultOf(node: QueryNode): () => ValidationResult {
    let latest: ValidationResult;
    node.validationResult$.subscribe(result => latest = result);
    return () => latest;
  }

  const flagged = (tag: string) => {
    const collisions = findAliasCollisions(root());
    return nodes(tag).map(node => collisions.has(node));
  };

  describe('the rule', () => {
    it('flags two link-entities with the same alias, anywhere in the tree', fakeAsync(() => {
      parse(query(link('', 'c') + link('', 'other', link('', 'c'))));
      expect(flagged('link-entity')).toEqual([true, false, true]);
      expect(findAliasCollisions(root()).get(nodes('link-entity')[0])).toBe(aliasMessage('c'));
      flush();
    }));

    it('flags the same alias on attributes under different entities', fakeAsync(() => {
      parse(query('<attribute name="name" alias="x" />' + link('<attribute name="city" alias="x" />')));
      expect(flagged('attribute')).toEqual([true, true]);
      expect(findAliasCollisions(root()).get(nodes('attribute')[0])).toBe(collisionMessage('x'));
      flush();
    }));

    it('flags an alias equal to the name of another column', fakeAsync(() => {
      parse(query('<attribute name="city" alias="name" /><attribute name="name" />'));
      expect(flagged('attribute')).toEqual([true, true]);
      flush();
    }));

    it('flags an aliased link-entity attribute named like a main entity column', fakeAsync(() => {
      parse(query('<attribute name="name" />' + link('<attribute name="fullname" alias="name" />')));
      expect(flagged('attribute')).toEqual([true, true]);
      flush();
    }));

    it('ignores case', fakeAsync(() => {
      parse(query('<attribute name="name" alias="X" /><attribute name="city" alias="x" />' + link('', 'C') + link('', 'c')));
      expect(flagged('attribute')).toEqual([true, true]);
      expect(flagged('link-entity')).toEqual([true, true]);
      flush();
    }));

    it('flags collisions in an aggregate query too', fakeAsync(() => {
      parse(query('<attribute name="revenue" alias="t" aggregate="sum" /><attribute name="cost" alias="t" aggregate="sum" />', ' aggregate="true"'));
      expect(flagged('attribute')).toEqual([true, true]);
      flush();
    }));

    it('flags the same attribute twice with the same alias, with one message per node', fakeAsync(() => {
      parse(query('<attribute name="name" alias="x" /><attribute name="name" alias="x" /><attribute name="city" alias="x" />'));
      expect(flagged('attribute')).toEqual([true, true, true]);
      expect(findAliasCollisions(root()).get(nodes('attribute')[0])).toBe(collisionMessage('x'));
      flush();
    }));

    it('does not flag the same attribute twice without an alias: Dataverse accepts it, the duplicate warning stays', fakeAsync(() => {
      parse(query('<attribute name="name" /><attribute name="Name" />'));
      expect(findAliasCollisions(root()).size).toBe(0);
      flush();
    }));

    it('does not flag different aliases of the same column', fakeAsync(() => {
      parse(query('<attribute name="name" alias="a" /><attribute name="name" alias="b" />'));
      expect(findAliasCollisions(root()).size).toBe(0);
      flush();
    }));

    it('does not flag unaliased attributes of different entities, or of two links', fakeAsync(() => {
      parse(query('<attribute name="name" />' + link('<attribute name="name" />', 'a') + link('<attribute name="name" />', 'b')));
      expect(findAliasCollisions(root()).size).toBe(0);
      flush();
    }));

    it('does not flag an attribute alias equal to a link-entity alias', fakeAsync(() => {
      parse(query('<attribute name="name" alias="c" />' + link('', 'c')));
      expect(findAliasCollisions(root()).size).toBe(0);
      flush();
    }));

    it('does not flag the alias of the main entity equal to a link-entity alias: Dataverse accepts it', fakeAsync(() => {
      parse(query(link('', 'A'), '', ' alias="a"'));
      expect(findAliasCollisions(root()).size).toBe(0);
      flush();
    }));

    it('does not flag an aggregate alias equal to the name of another attribute, or to its own column', fakeAsync(() => {
      parse(query(
        '<attribute name="statecode" alias="g" groupby="true" /><attribute name="accountid" alias="statecode" aggregate="count" />' +
        '<attribute name="name" alias="name" groupby="true" />', ' aggregate="true"'));
      expect(findAliasCollisions(root()).size).toBe(0);
      flush();
    }));
  });

  describe('the node result', () => {
    it('gives an error to every node of the group and closes the query', fakeAsync(() => {
      parse(query('<attribute name="name" alias="x" /><attribute name="city" alias="x" />'));
      const [first, second] = nodes('attribute');
      const firstResult = resultOf(first);
      const secondResult = resultOf(second);
      tick(50);

      expect(firstResult().errors).toEqual([collisionMessage('x')]);
      expect(secondResult().errors).toEqual([collisionMessage('x')]);
      expect(treeResult.isValid).toBeFalse();
      flush();
    }));

    it('gives a node one message when its name and its alias are the same', fakeAsync(() => {
      parse(query('<attribute name="name" alias="name" /><attribute name="city" alias="Name" />'));
      const result = resultOf(nodes('attribute')[0]);
      tick(50);

      expect(result().errors).toEqual([collisionMessage('name')]);
      flush();
    }));

    it('marks link-entities by alias', fakeAsync(() => {
      parse(query(link('', 'c') + link('', 'c')));
      const results = nodes('link-entity').map(resultOf);
      tick(50);

      results.forEach(result => expect(result().errors).toContain(aliasMessage('c')));
      flush();
    }));

    it('takes the error off the other node after an edit of one', fakeAsync(() => {
      parse(query('<attribute name="name" alias="x" /><attribute name="city" alias="x" />'));
      const [first, second] = nodes('attribute');
      const firstResult = resultOf(first);
      const secondResult = resultOf(second);
      tick(50);
      expect(firstResult().errors).toContain(collisionMessage('x'));

      second.setAttribute(AttributeData.Attribute.Alias, 'y');
      tick(50);

      expect(firstResult().errors).not.toContain(collisionMessage('x'));
      expect(secondResult().errors).not.toContain(collisionMessage('x'));
      flush();
    }));

    it('takes the error off the other node after the removal of one', fakeAsync(() => {
      parse(query(link('', 'c') + link('', 'c')));
      const [first, second] = nodes('link-entity');
      const firstResult = resultOf(first);
      tick(50);
      expect(firstResult().errors).toContain(aliasMessage('c'));

      nodeTree.removeNode(second);
      tick(50);

      expect(firstResult().errors).not.toContain(aliasMessage('c'));
      flush();
    }));

    it('follows a tree replaced by Parse, which emits no treeChanged$', fakeAsync(() => {
      parse(query('<attribute name="name" alias="x" /><attribute name="city" alias="x" />'));
      tick(50);
      expect(treeResult.errors).toContain(collisionMessage('x'));

      parse(query('<attribute name="name" alias="x" /><attribute name="city" alias="y" />'));
      const results = nodes('attribute').map(resultOf);
      tick(50);

      results.forEach(result => expect(result().errors).not.toContain(collisionMessage('x')));
      expect(treeResult.errors).not.toContain(collisionMessage('x'));
      flush();
    }));

    it('reports a collision of a freshly parsed tree', fakeAsync(() => {
      parse(query('<attribute name="name" alias="x" /><attribute name="city" alias="y" />'));
      tick(50);
      parse(query('<attribute name="name" alias="x" /><attribute name="city" alias="X" />'));
      const results = nodes('attribute').map(resultOf);
      tick(50);

      expect(results.map(result => result().errors)).toEqual([[collisionMessage('x')], [collisionMessage('X')]]);
      expect(treeResult.errors).toContain(collisionMessage('x'));
      flush();
    }));
  });

  describe('Execute', () => {
    it('is closed by a collision, opened by "Skip validation", closed again when it is turned off', fakeAsync(() => {
      const executor = jasmine.createSpyObj('XmlExecutorService', ['execute', 'executeText']);
      const render = jasmine.createSpyObj('QueryRenderService', ['renderXmlRequest']);
      render.renderXmlRequest.and.returnValue('<fetch />');
      const component = TestBed.runInInjectionContext(
        () => new QueryTreeButtonBlockComponent(nodeTree, executor, render, TestBed.inject(SkipValidationService)));
      component.ngOnInit();
      const canExecute: boolean[] = [];
      component.canExecute$.subscribe(value => canExecute.push(value));
      const last = () => canExecute[canExecute.length - 1];

      parse(query('<attribute name="name" alias="x" /><attribute name="city" alias="x" />'));
      tick(50);
      expect(last()).toBeFalse();

      component.skipValidationControl.setValue(true);
      expect(last()).toBeTrue();
      component.execute();
      expect(executor.execute).toHaveBeenCalledTimes(1);

      component.skipValidationControl.setValue(false);
      expect(last()).toBeFalse();

      const second = nodes('attribute')[1];
      second.setAttribute(AttributeData.Attribute.Alias, 'y');
      tick(50);
      expect(treeResult.errors).not.toContain(collisionMessage('x'));
      flush();
      TestBed.inject(SkipValidationService).set(false);
    }));
  });
});
