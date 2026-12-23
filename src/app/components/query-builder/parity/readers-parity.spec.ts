/**
 * The new warnings, column plan, entity set name, join warnings and text of a tree against the old ones, on every
 * query of the parity cases. Temporary: it goes away together with the old code, in the next commit.
 */
import { TestBed } from '@angular/core/testing';
import * as cases0 from './cases/action-validation.cases';
import * as cases1 from './cases/attribute.cases';
import * as cases2 from './cases/checking-scenarios.cases';
import * as cases3 from './cases/condition-rules.cases';
import * as cases4 from './cases/condition.cases';
import * as cases5 from './cases/field.cases';
import * as cases6 from './cases/filter-order.cases';
import * as cases7 from './cases/link.cases';
import * as cases8 from './cases/metadata-rules.cases';
import * as cases9 from './cases/moved-name-checks.cases';
import * as cases10 from './cases/moved-node-rules.cases';
import * as cases11 from './cases/moved-tree-rules.cases';
import * as cases12 from './cases/root-entity.cases';
import * as cases13 from './cases/round-trip.cases';
import * as cases14 from './cases/selection.cases';
import * as cases15 from './cases/structure-rules.cases';
import * as cases16 from './cases/structure.cases';
import * as cases17 from './cases/value-rules.cases';
import { xml } from '@codemirror/lang-xml';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { AttributeData } from '../models/constants/attribute-data';
import { findWarnings } from '../core/warnings';
import { render } from '../core/render';
import { QueryNode } from '../models/query-node';
import { NodeTreeService } from '../services/node-tree.service';
import { provideQueryBuilderTesting } from '../services/query-builder-test-providers';
import { renderFetchXmlWithSpans } from '../services/query-render.service';
import { findNodeWarnings } from '../services/query-warnings';
import { buildColumnPlan, buildPlanOfTree } from '../services/result-table/column-plan';
import { SkipValidationService } from '../services/skip-validation.service';
import { generateFetchXml } from '../services/xml-parsing-services/generate-fetch-xml';
import { XmlParseService } from '../services/xml-parsing-services/xml-parse.service';
import { readOldTree } from '../store/old-tree-reader';

const modules = [cases0, cases1, cases2, cases3, cases4, cases5, cases6, cases7, cases8, cases9, cases10, cases11, cases12, cases13, cases14, cases15, cases16, cases17];

/** Every string of the case tables that is a whole query. */
function queriesOf(value: unknown, found: Set<string>, seen = new Set<unknown>()): Set<string> {
  if (typeof value === 'string') {
    if (value.includes('<fetch')) found.add(value);
  } else if (value && typeof value === 'object' && !seen.has(value)) {
    seen.add(value);
    Object.values(value).forEach(item => queriesOf(item, found, seen));
  }
  return found;
}

const QUERIES = [...queriesOf(modules.map(module => ({ ...module })), new Set<string>()),
  generateFetchXml(200).text, generateFetchXml(1000).text];

describe('Readers parity: old against new', () => {
  beforeEach(() => TestBed.configureTestingModule({ providers: provideQueryBuilderTesting() }));

  it('gives the same warnings, column plan and text for every query of the cases', () => {
    TestBed.inject(SkipValidationService).set(true);
    const parseService = TestBed.inject(XmlParseService);
    const nodeTree = TestBed.inject(NodeTreeService);
    let compared = 0;
    let withWarnings = 0;
    let withColumns = 0;
    const failures: string[] = [];

    for (const query of QUERIES) {
      const view = new EditorView({ state: EditorState.create({ doc: query, extensions: [xml()] }) });
      const parsed = parseService.parseXmlManually(view).success;
      view.destroy();
      if (!parsed) continue;

      const root: QueryNode = nodeTree.getNodeTree().value.root;
      const tree = readOldTree(root).tree;
      const oldWarnings = new Map([...findNodeWarnings(root)].map(([node, list]) => [node.id, list]));
      const newWarnings = findWarnings(tree);
      const oldText = renderFetchXmlWithSpans(root);
      const newText = render(tree);

      try {
        expect(new Map(newWarnings)).toEqual(oldWarnings);
        expect(buildPlanOfTree(tree)).toEqual(buildColumnPlan(root));
        expect(newText.text).toBe(oldText.text);
        expect([...newText.spans]).toEqual([...oldText.spans].map(([node, span]) => [node.id, span]));
      } catch (error) {
        failures.push(`${query}\n${(error as Error).message}`);
      }
      compared++;
      withWarnings += newWarnings.size ? 1 : 0;
      withColumns += buildPlanOfTree(tree).entities.length ? 1 : 0;
    }

    console.log(`[readers parity] ${compared} of ${QUERIES.length} queries compared, ${withWarnings} with warnings, ${withColumns} with columns`);
    expect(failures).toEqual([]);
    expect(compared).toBeGreaterThan(200);
    expect(withWarnings).toBeGreaterThan(10);
  });

  // The number inputs of the fetch form write a number into the old tree
  it('differs where the old warnings threw on a number in top', () => {
    const root = TestBed.inject(NodeTreeService).getNodeTree().value.root;
    root.setAttribute(AttributeData.Root.Distinct, 'true');
    root.setAttribute(AttributeData.Root.Top, 10 as unknown as string);

    expect(() => findNodeWarnings(root)).toThrowError(TypeError);
    expect(findWarnings(readOldTree(root).tree).size).toBe(0);
  });
});
