import { TestBed, fakeAsync, flush, tick } from '@angular/core/testing';
import { take } from 'rxjs';
import { QueryNode } from '../models/query-node';
import { NodeFactoryService } from '../services/attribute-services/node-factory.service';
import { NodeTreeService } from '../services/node-tree.service';
import { provideQueryBuilderTesting } from '../services/query-builder-test-providers';
import { renderFetchXmlWithSpans } from '../services/query-render.service';
import { readTree } from './bridge';
import { Command, setAttribute, setConditionColumn, setOperator, wrapInLink } from './commands';
import { patchTree } from './patcher';
import { render } from './render';
import { validate } from './rules';
import { parseIntoTree } from './test-support';
import { entityNameQuery, linkHeavyQuery } from './test-queries';
import { ModelNode, indexOf, updateNode, valueOf } from './tree';

/** The prototype must agree with the old code, or its timings and patches say nothing. */
describe('PER-236 prototype: parity with the old tree', () => {
  let nodeTree: NodeTreeService;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: provideQueryBuilderTesting() });
    nodeTree = TestBed.inject(NodeTreeService);
  });

  const flat = (tree: ModelNode) => indexOf(tree).active;

  function expectSameRender(root: QueryNode, tree: ModelNode): void {
    const old = renderFetchXmlWithSpans(root);
    const fresh = render(tree);
    expect(fresh.text).toBe(old.text);
    expect([...fresh.spans]).toEqual([...old.spans].map(([node, span]) => [node.id, span]));
  }

  it('renders the same text and spans, with comments and turned-off nodes', fakeAsync(() => {
    const text = linkHeavyQuery(30).text
      .replace('<attribute name="fullname" />', '<!--a--b--><attribute name="fullname" /><!-- after -->')
      .replace('<filter type="and">', '<filter type="and">\n      <!-- off: <condition attribute="revenue" operator="null" /> -->');
    const root = parseIntoTree(linkHeavyQuery(30).text);
    expectSameRender(root, readTree(root, null));

    const commented = parseIntoTree(text.replace('<!--a--b-->', '<!-- note -->'));
    const link = [...nodeTree.getNodeTree().value].find(node => node.tagName === 'link-entity')!;
    nodeTree.setDisabled(link, true);
    expectSameRender(commented, readTree(commented, null));
    flush();
  }));

  it('keeps the object of an unchanged subtree', fakeAsync(() => {
    const root = parseIntoTree(linkHeavyQuery(60).text);
    const first = readTree(root, null);

    expect(readTree(root, first)).toBe(first);

    const condition = [...nodeTree.getNodeTree().value].find(node => node.tagName === 'condition')!;
    condition.findAttribute('attribute')!.value$.next('other');
    const second = readTree(root, first);
    const changed = flat(second).filter(node => indexOf(first).byId.get(node.id) !== node);

    // The condition and its ancestors: filter, link-entity, entity, fetch
    expect(changed.map(node => node.tag)).toEqual(['fetch', 'entity', 'link-entity', 'filter', 'condition']);
    flush();
  }));

  it('reports the same structural errors as the old validators', fakeAsync(() => {
    const text = entityNameQuery(60).text
      .replace('<fetch top="50">', '<fetch top="50" page="2">')
      .replace('alias="c1"', 'alias="c0"')
      .replace('alias="mail1"', 'alias="mail0"')
      .replace('entityname="c1"', 'entityname="nothing"')
      .replace('<attribute name="fullname" />', '<attribute />')
      .replace(/value="a\d+%"/, 'value=""');
    const root = parseIntoTree(text);
    tick(100);

    let old: string[] = [];
    nodeTree.errorGroups$.pipe(take(1)).subscribe(groups => old = groups.flatMap(group =>
      group.errors.map(error => `${group.node?.id} ${error.message}`)));
    const fresh = validate(readTree(root, null)).map(problem => `${problem.nodeId} ${problem.message}`);

    expect(fresh.length).toBeGreaterThan(8);
    expect([...fresh].sort()).toEqual([...old].sort());
    flush();
  }));

  it('patches the old objects in place to the computed tree', fakeAsync(() => {
    const factory = TestBed.inject(NodeFactoryService);
    const root = parseIntoTree(linkHeavyQuery(60).text);
    let model = readTree(root, null);
    const nodes = () => [...nodeTree.getNodeTree().value];
    const link = nodes().find(node => node.tagName === 'link-entity')!;
    const condition = nodes().find(node => node.tagName === 'condition')!;

    const commands: [string, Command][] = [
      ['operator', setOperator(condition.id, 'eq')],
      ['column', setConditionColumn(condition.id, 'name', { reset: true })],
      ['link above', wrapInLink(link.id, 'model-wrap', { name: 'account', from: 'accountid', to: 'parentcustomerid' })],
      ['turn off', tree => updateNode(tree, link.id, node => ({ ...node, disabled: true }))],
      ['alias', setAttribute(link.id, 'alias', 'renamed')]
    ];

    for (const [name, command] of commands) {
      const next = command(model);
      const report = patchTree({ nodeTree, factory }, model, next);

      expect(readTree(root, null), name).toEqual(next);
      expect(report.foreignWrites, name).toBe(0);
      expectSameRender(root, next);
      model = next;
    }

    expect(nodes().find(node => node.id === link.id)).toBe(link);
    expect(nodes().find(node => node.id === condition.id)).toBe(condition);
    expect(valueOf(indexOf(model).byId.get(condition.id), 'operator')).toBe('eq');
    tick(100);
    flush();
  }));
});
