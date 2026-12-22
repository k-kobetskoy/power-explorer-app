import { TestBed } from '@angular/core/testing';
import { EditorView } from '@codemirror/view';
import { provideIcons } from '@ng-icons/core';
import { lucideArrowLeftRight } from '@ng-icons/lucide';
import { CodeEditorComponent } from '../code-editor/code-editor.component';
import { NodeFactoryService } from '../services/attribute-services/node-factory.service';
import { NodeTreeService } from '../services/node-tree.service';
import { provideQueryBuilderTesting } from '../services/query-builder-test-providers';
import { snapshotOf } from '../services/query-snapshot-reader';
import { readTree } from './bridge';
import { setAttribute, wrapInLink } from './commands';
import { patchTree } from './patcher';
import { render } from './render';
import { validate } from './rules';
import { parseIntoTree } from './test-support';
import { entityNameQuery, linkHeavyQuery } from './test-queries';
import { ModelNode, indexOf } from './tree';

const WARMUP = 30;
const RUNS = 100;
/** A slow stage stops here, with fewer runs. */
const STAGE_BUDGET_MS = 6000;
const SHAPES = { 'link-heavy': linkHeavyQuery, entityname: entityNameQuery };

function stats(values: number[]): string {
  const sorted = [...values].sort((a, b) => a - b);
  const at = (share: number) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))];
  return `${at(0.5).toFixed(1)}/${at(0.95).toFixed(1)}`;
}

function timed<T>(into: number[], action: () => T): T {
  const start = performance.now();
  const result = action();
  into.push(performance.now() - start);
  return result;
}

/** Warm-up, then timed runs. Each run returns the time it took of what it wants to measure, by name. */
function repeat(run: (i: number) => Record<string, number>): Record<string, number[]> {
  const times: Record<string, number[]> = {};
  const warmupStart = performance.now();
  let i = 0;
  while (i < WARMUP && performance.now() - warmupStart < STAGE_BUDGET_MS / 4) run(i++);
  const start = performance.now();
  for (let done = 0; done < RUNS && performance.now() - start < STAGE_BUDGET_MS; done++) {
    Object.entries(run(i++)).forEach(([name, value]) => (times[name] ??= []).push(value));
  }
  return times;
}

function report(title: string, times: Record<string, number[]>): void {
  const columns = Object.entries(times).map(([name, values]) => `${name}=${stats(values)} (n=${values.length})`);
  console.log(`[per236] ${title} | median/p95 ms | ${columns.join(' | ')}`);
}

const typedCondition = (model: ModelNode) => {
  const conditions = indexOf(model).active.filter(node => node.tag === 'condition');
  return conditions[Math.floor(conditions.length / 2)].id;
};

describe('PER-236 prototype: timings', () => {
  let nodeTree: NodeTreeService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [...provideQueryBuilderTesting(), provideIcons({ lucideArrowLeftRight })]
    });
    nodeTree = TestBed.inject(NodeTreeService);
  });

  for (const size of [200, 1000]) {
    for (const [shape, generate] of Object.entries(SHAPES)) {
      it(`P1 one key press, ${size} nodes, ${shape}`, () => {
        const { text, nodeCount } = generate(size);
        let model = readTree(parseIntoTree(text), null);
        expect(indexOf(model).active.length).toBe(nodeCount);
        const id = typedCondition(model);

        const fixture = TestBed.createComponent(CodeEditorComponent);
        fixture.nativeElement.style.cssText = 'display:block;width:800px';
        fixture.detectChanges();
        const view: EditorView = (fixture.componentInstance as any).editorView;
        view.dom.style.height = '600px';
        nodeTree.xmlRequest$.next(render(model).text);
        view.coordsAtPos(0);
        let problems = 0;

        const times = repeat(i => {
          const stage: number[] = [];
          const next = timed(stage, () => setAttribute(id, 'value', `typed ${i}`)(model));
          timed(stage, () => indexOf(next));
          problems = timed(stage, () => validate(next)).length;
          const rendered = timed(stage, () => render(next));
          timed(stage, () => {
            nodeTree.xmlRequest$.next(rendered.text);
            view.coordsAtPos(0);
          });
          model = next;
          const [command, index, rules, xml, editor] = stage;
          return { command, index, rules, render: xml, editor, total: command + index + rules + xml + editor };
        });
        report(`P1 nodes=${nodeCount} ${shape} problems=${problems} chars=${view.state.doc.length}`, times);
        expect(view.state.doc.toString()).toBe(render(model).text);
        expect(view.viewport.to).toBeLessThan(view.state.doc.length);

        const replace = repeat(i => {
          const rendered = render(setAttribute(id, 'value', `replaced ${i}`)(model)).text;
          const stage: number[] = [];
          (fixture.componentInstance as any).shownXml = rendered;
          timed(stage, () => {
            view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: rendered } });
            view.coordsAtPos(0);
          });
          return { fullReplace: stage[0] };
        });
        report(`P1 editor full replacement nodes=${nodeCount} ${shape}`, replace);
        fixture.destroy();
      }, 120000);
    }

    it(`P2 bridge and patcher, ${size} nodes`, () => {
      const factory = TestBed.inject(NodeFactoryService);
      const { text, nodeCount } = entityNameQuery(size);
      const root = parseIntoTree(text);
      const tree = nodeTree.getNodeTree().value;
      // What the tree panel subscribes to, next to the validation the service keeps by itself
      const warnings = nodeTree.warnings$.subscribe();
      let model = readTree(root, null);
      const id = typedCondition(model);
      const written = [...tree].find(node => node.id === id)!.findAttribute('value')!;

      report(`P2 bridge nodes=${nodeCount}`, repeat(i => {
        written.value$.next(`bridge ${i}`);
        const stage: number[] = [];
        model = timed(stage, () => readTree(root, model));
        timed(stage, () => snapshotOf(root, null));
        return { snapshotAndReconcile: stage[0], oldHistorySnapshot: stage[1] };
      }));
      expect(readTree(root, model)).toBe(model);

      report(`P2 patcher one value nodes=${nodeCount}`, repeat(i => {
        const next = setAttribute(id, 'value', `patch ${i}`)(model);
        const stage: number[] = [];
        timed(stage, () => patchTree({ nodeTree, factory }, model, next, { emitTreeChanged: false }));
        model = next;
        return { patcher: stage[0] };
      }));
      expect(written.value$.value).toBe(indexOf(model).byId.get(id)!.attributes.find(a => a.name === 'value')!.value);

      const link = indexOf(model).links[Math.floor(indexOf(model).links.length / 2)];
      report(`P2 patcher link above and back nodes=${nodeCount}`, repeat(i => {
        const wrapped = wrapInLink(link.id, `model-wrap-${i}`, { name: 'account', from: 'accountid', to: 'parentcustomerid' })(model);
        const stage: number[] = [];
        const silent = { emitTreeChanged: false, emitNodeTree: 'structural' as const };
        // The nodeTree$ emission of a structural patch is timed on its own below
        const subject = nodeTree.getNodeTree();
        const emit = subject.next;
        subject.next = () => undefined;
        timed(stage, () => patchTree({ nodeTree, factory }, model, wrapped, silent));
        timed(stage, () => patchTree({ nodeTree, factory }, wrapped, model, silent));
        subject.next = emit;
        return { insert: stage[0], remove: stage[1] };
      }));

      report(`P2 reactions of the old tree nodes=${nodeCount}`, repeat(i => {
        written.value$.next(`react ${i}`);
        const stage: number[] = [];
        timed(stage, () => root.onTreeChanged!());
        timed(stage, () => nodeTree.getNodeTree().next(tree));
        return { treeChanged: stage[0], nodeTreeEmission: stage[1] };
      }));
      warnings.unsubscribe();
    }, 120000);
  }
});
