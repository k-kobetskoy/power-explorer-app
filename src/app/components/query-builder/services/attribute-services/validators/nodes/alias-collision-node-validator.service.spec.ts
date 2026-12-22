import type { MockedObject } from 'vitest';
import { TestBed, fakeAsync, flush, tick } from '@angular/core/testing';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { xml as xmlLanguage } from '@codemirror/lang-xml';
import { AttributeData } from 'src/app/components/query-builder/models/constants/attribute-data';
import { QueryNode } from 'src/app/components/query-builder/models/query-node';
import { QueryTreeButtonBlockComponent } from 'src/app/components/query-builder/query-tree-button-block/query-tree-button-block.component';
import { NodeTreeService } from '../../../node-tree.service';
import { provideQueryBuilderTesting } from '../../../query-builder-test-providers';
import { SkipValidationService } from '../../../skip-validation.service';
import { ValidationResult } from '../../../validation.service';
import { XmlParseService } from '../../../xml-parsing-services/xml-parse.service';
import { QueryRenderService } from '../../../query-render.service';
import { XmlExecutorService } from '../../../xml-executor.service';
import { findAliasCollisions } from '../../../query-warnings';
import { EntityEntityService } from '../../../entity-services/entity-entity.service';
import { NEVER, of, throwError } from 'rxjs';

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
    view = new EditorView({ state: EditorState.create({ doc: text.trim(), extensions: [xmlLanguage()] }) });
    expect(parseService.parseXmlManually(view).success).toBe(true);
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

  describe('a link-entity of type matchfirstrowusingcrossapply (PER-190)', () => {
    const crossApply = (attributes: string, type = 'matchfirstrowusingcrossapply') =>
      `<link-entity name="contact" from="parentcustomerid" to="accountid" link-type="${type}">${attributes}</link-entity>`;
    const primaryKeyOf = (entityName: string) => entityName === 'account' ? 'accountid' : undefined;
    const bareMessage = (name: string) => collisionMessage(name);
    const keyMessage = (name: string) =>
      `The column name '${name}' is the primary key of the main entity, which Dataverse returns on its own; column names must be unique in the query`;
    const aliasOnColumnMessage =
      "A link-entity of type 'matchfirstrowusingcrossapply' does not accept an alias on its columns: Dataverse rejects the query";
    const messages = (key?: (entityName: string) => string | undefined) => {
      const collisions = findAliasCollisions(root(), key);
      return nodes('attribute').map(node => collisions.get(node) ?? null);
    };

    it('flags a column named like an attribute of the main entity, ignoring case', fakeAsync(() => {
      parse(query('<attribute name="name" />' + crossApply('<attribute name="Name" />')));
      expect(messages()).toEqual([bareMessage('name'), bareMessage('Name')]);
      flush();
    }));

    it('flags a column named like the alias of a main entity attribute', fakeAsync(() => {
      parse(query('<attribute name="city" alias="name" />' + crossApply('<attribute name="name" />')));
      expect(messages()).toEqual([bareMessage('name'), bareMessage('name')]);
      flush();
    }));

    it('flags the same column of two cross apply links', fakeAsync(() => {
      parse(query(crossApply('<attribute name="fullname" />') + crossApply('<attribute name="fullname" />')));
      expect(messages()).toEqual([bareMessage('fullname'), bareMessage('fullname')]);
      flush();
    }));

    it('keeps the same field twice without an alias in one cross apply link a duplicate warning', fakeAsync(() => {
      parse(query(crossApply('<attribute name="fullname" /><attribute name="fullname" />')));
      expect(findAliasCollisions(root()).size).toBe(0);
      flush();
    }));

    it('flags the primary key of the main entity although it is not selected', fakeAsync(() => {
      parse(query('<attribute name="name" />' + crossApply('<attribute name="AccountId" />')));
      expect(messages(primaryKeyOf)).toEqual([null, keyMessage('AccountId')]);
      flush();
    }));

    it('says nothing about the primary key while the metadata is not there', fakeAsync(() => {
      parse(query('<attribute name="name" />' + crossApply('<attribute name="accountid" />')));
      expect(messages()).toEqual([null, null]);
      expect(messages(() => undefined)).toEqual([null, null]);
      flush();
    }));

    it('reports a selected primary key as an ordinary column collision', fakeAsync(() => {
      parse(query('<attribute name="accountid" />' + crossApply('<attribute name="accountid" />')));
      expect(messages(primaryKeyOf)).toEqual([bareMessage('accountid'), bareMessage('accountid')]);
      flush();
    }));

    it('does not take a primary key of another table for the main one', fakeAsync(() => {
      parse(query(crossApply('<attribute name="contactid" />')));
      expect(messages(primaryKeyOf)).toEqual([null]);
      flush();
    }));

    describe('in a distinct or an aggregate query (PER-223)', () => {
      it('does not check the primary key of the main entity in a distinct query, where Dataverse does not add it', fakeAsync(() => {
        parse(query('<attribute name="name" />' + crossApply('<attribute name="accountid" />'), ' distinct="true"'));
        expect(messages(primaryKeyOf)).toEqual([null, null]);
        flush();
      }));

      it('reads distinct "1" as true, like the rest of the app', fakeAsync(() => {
        parse(query(crossApply('<attribute name="accountid" />'), ' distinct="1"'));
        expect(messages(primaryKeyOf)).toEqual([null]);
        flush();
      }));

      it('still checks the primary key when distinct is false', fakeAsync(() => {
        parse(query(crossApply('<attribute name="accountid" />'), ' distinct="false"'));
        expect(messages(primaryKeyOf)).toEqual([keyMessage('accountid')]);
        flush();
      }));

      it('does not check the primary key in an aggregate query', fakeAsync(() => {
        parse(query('<attribute name="name" alias="n" groupby="true" />' + crossApply('<attribute name="accountid" groupby="true" />'), ' aggregate="true"'));
        expect(messages(primaryKeyOf)).toEqual([null, null]);
        flush();
      }));

      it('does not check the primary key when the query is both distinct and aggregate', fakeAsync(() => {
        parse(query(crossApply('<attribute name="accountid" groupby="true" />'), ' aggregate="true" distinct="true"'));
        expect(messages(primaryKeyOf)).toEqual([null]);
        flush();
      }));

      it('still flags a column named like a selected column of the main entity in a distinct query', fakeAsync(() => {
        parse(query('<attribute name="accountid" />' + crossApply('<attribute name="accountid" />'), ' distinct="true"'));
        expect(messages(primaryKeyOf)).toEqual([bareMessage('accountid'), bareMessage('accountid')]);
        flush();
      }));

      it('still flags the same column of two cross apply links in a distinct query', fakeAsync(() => {
        parse(query(crossApply('<attribute name="fullname" />') + crossApply('<attribute name="fullname" />'), ' distinct="true"'));
        expect(messages(primaryKeyOf)).toEqual([bareMessage('fullname'), bareMessage('fullname')]);
        flush();
      }));

      it('still flags an alias on a column of the link in a distinct query', fakeAsync(() => {
        parse(query(crossApply('<attribute name="fullname" alias="x" />'), ' distinct="true"'));
        expect(messages(primaryKeyOf)).toEqual([aliasOnColumnMessage]);
        flush();
      }));

      it('accepts an alias on a count column of the link in an aggregate query', fakeAsync(() => {
        parse(query('<attribute name="name" alias="n" groupby="true" />' + crossApply('<attribute name="accountid" alias="c" aggregate="count" />'), ' aggregate="true"'));
        expect(messages(primaryKeyOf)).toEqual([null, null]);
        flush();
      }));

      it('flags an alias on any other column of the link in an aggregate query', fakeAsync(() => {
        parse(query('<attribute name="name" alias="n" groupby="true" />' + crossApply(
          '<attribute name="fullname" alias="a" groupby="true" /><attribute name="createdon" alias="b" aggregate="max" />' +
          '<attribute name="fullname" alias="c" aggregate="countcolumn" />'), ' aggregate="true"'));
        expect(messages(primaryKeyOf)).toEqual([null, aliasOnColumnMessage, aliasOnColumnMessage, aliasOnColumnMessage]);
        flush();
      }));

      it('flags an alias on a count column when the query is not an aggregate one', fakeAsync(() => {
        parse(query(crossApply('<attribute name="fullname" alias="c" aggregate="count" />')));
        expect(messages(primaryKeyOf)).toEqual([aliasOnColumnMessage]);
        flush();
      }));

      it('treats the alias of an accepted count column as its column name', fakeAsync(() => {
        parse(query('<attribute name="name" alias="c" groupby="true" />' + crossApply('<attribute name="fullname" alias="C" aggregate="count" />'), ' aggregate="true"'));
        expect(messages(primaryKeyOf)).toEqual([bareMessage('c'), bareMessage('C')]);
        flush();
      }));
    });

    it('flags an alias on a column of the link, whatever the case of the type', fakeAsync(() => {
      parse(query(crossApply('<attribute name="fullname" alias="x" />', 'MatchFirstRowUsingCrossApply')));
      expect(messages()).toEqual([aliasOnColumnMessage]);
      flush();
    }));

    it('does not flag a column of another link type, which is named by its prefix', fakeAsync(() => {
      parse(query('<attribute name="name" />' + crossApply('<attribute name="name" />', 'inner') + crossApply('<attribute name="accountid" />', 'outer')));
      expect(messages(primaryKeyOf)).toEqual([null, null, null]);
      flush();
    }));

    it('does not flag an alias on a column of another link type', fakeAsync(() => {
      parse(query(crossApply('<attribute name="fullname" alias="x" />', 'inner')));
      expect(messages()).toEqual([null]);
      flush();
    }));

    it('follows a change of the link type, in both directions', fakeAsync(() => {
      parse(query('<attribute name="name" />' + crossApply('<attribute name="name" /><attribute name="city" alias="x" />', 'inner')));
      const [main, same, aliased] = nodes('attribute');
      const results = [main, same, aliased].map(resultOf);
      tick(50);
      expect(results.map(result => result().errors)).toEqual([[], [], []]);

      nodes('link-entity')[0].setAttribute(AttributeData.Link.Type, 'matchfirstrowusingcrossapply');
      tick(50);
      expect(results.map(result => result().errors)).toEqual([[bareMessage('name')], [bareMessage('name')], [aliasOnColumnMessage]]);
      expect(treeResult.isValid).toBe(false);

      nodes('link-entity')[0].setAttribute(AttributeData.Link.Type, 'inner');
      tick(50);
      expect(results.map(result => result().errors)).toEqual([[], [], []]);
      flush();
    }));

    it('shows the error of a column with an alias on its alias, and of a column without one on its name', fakeAsync(() => {
      parse(query('<attribute name="name" />' + crossApply('<attribute name="name" /><attribute name="city" alias="x" />')));
      const results = nodes('attribute').map(resultOf);
      tick(50);

      expect(results.map(result => result().targets?.[0].field)).toEqual(['name', 'name', 'alias']);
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
      expect(treeResult.isValid).toBe(false);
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
      const executor = {
        execute: vi.fn().mockName('XmlExecutorService.execute'),
        executeText: vi.fn().mockName('XmlExecutorService.executeText')
      } as unknown as MockedObject<XmlExecutorService>;
      const render = {
        renderXmlRequest: vi.fn().mockName('QueryRenderService.renderXmlRequest')
      } as unknown as MockedObject<QueryRenderService>;
      render.renderXmlRequest.mockReturnValue('<fetch />');
      const component = TestBed.runInInjectionContext(
        () => new QueryTreeButtonBlockComponent(nodeTree, executor, render, TestBed.inject(SkipValidationService)));
      component.ngOnInit();
      const canExecute: boolean[] = [];
      component.canExecute$.subscribe(value => canExecute.push(value));
      const last = () => canExecute[canExecute.length - 1];

      parse(query('<attribute name="name" alias="x" /><attribute name="city" alias="x" />'));
      tick(50);
      expect(last()).toBe(false);

      component.skipValidationControl.setValue(true);
      expect(last()).toBe(true);
      component.execute();
      expect(executor.execute).toHaveBeenCalledTimes(1);

      component.skipValidationControl.setValue(false);
      expect(last()).toBe(false);

      const second = nodes('attribute')[1];
      second.setAttribute(AttributeData.Attribute.Alias, 'y');
      tick(50);
      expect(treeResult.errors).not.toContain(collisionMessage('x'));
      flush();
      TestBed.inject(SkipValidationService).set(false);
    }));
  });
});

describe('AliasCollisionNodeValidatorService with the entity metadata (PER-190)', () => {
  let nodeTree: NodeTreeService;
  let parseService: XmlParseService;
  let view: EditorView;

  const entities = [{ logicalName: 'account', displayName: 'Account', entitySetName: 'accounts', primaryIdAttribute: 'accountid' }];
  const xml = (columns: string) => `<fetch><entity name="account"><attribute name="name" />` +
    `<link-entity name="contact" from="parentcustomerid" to="accountid" link-type="matchfirstrowusingcrossapply">${columns}</link-entity></entity></fetch>`;

  function setUp(getEntities: () => unknown) {
    TestBed.configureTestingModule({
      providers: [...provideQueryBuilderTesting(), { provide: EntityEntityService, useValue: { getEntities, changes$: NEVER } }]
    });
    nodeTree = TestBed.inject(NodeTreeService);
    parseService = TestBed.inject(XmlParseService);
  }

  function errorsOfColumn(text: string): string[] {
    view?.destroy();
    view = new EditorView({ state: EditorState.create({ doc: text, extensions: [xmlLanguage()] }) });
    expect(parseService.parseXmlManually(view).success).toBe(true);
    const column = nodeTree.getNodeTree().value.root.next!.next!.next!.next;
    expect(column!.tagName).toBe('attribute');
    let result!: ValidationResult;
    column!.validationResult$.subscribe(value => result = value);
    tick(50);
    return result.errors;
  }

  afterEach(() => view?.destroy());

  it('flags the primary key that the entity list names', fakeAsync(() => {
    setUp(() => of(entities));
    expect(errorsOfColumn(xml('<attribute name="accountid" />'))).toEqual([
      "The column name 'accountid' is the primary key of the main entity, which Dataverse returns on its own; column names must be unique in the query"]);
    flush();
  }));

  it('does not flag it when the entity list cannot be loaded', fakeAsync(() => {
    setUp(() => throwError(() => new Error('offline')));
    expect(errorsOfColumn(xml('<attribute name="accountid" />'))).toEqual([]);
    flush();
  }));
});
