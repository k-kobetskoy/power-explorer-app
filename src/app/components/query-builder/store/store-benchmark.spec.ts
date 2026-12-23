/**
 * What the store costs on large queries. Prints the times (`--reporters verbose` shows them) and asserts only that
 * each measured step did its work: a time limit would fail on a slow machine.
 *
 * "Alone" is the store's own work. The other rows include the pass of the checks over the whole query, which the
 * app pays for the same change.
 */
import { TestBed } from '@angular/core/testing';
import { xml } from '@codemirror/lang-xml';
import { EditorState } from '@codemirror/state';
import { provideSpartanHlm } from '@spartan-ng/helm/utils';
import { BuilderState, Command } from '../core/command';
import { setAttribute } from '../core/field-commands';
import { treeFrom } from '../core/parse';
import { addNode, removeNode } from '../core/structure-commands';
import { indexOf } from '../core/tree-index';
import { IAttributeData } from '../models/constants/attribute-data';
import { QueryNode } from '../models/query-node';
import { newNodeId } from '../models/query-snapshot';
import { NodeTreeService } from '../services/node-tree.service';
import { provideQueryBuilderTesting } from '../services/query-builder-test-providers';
import { QueryChecksService } from '../services/query-checks.service';
import { snapshotOfModel } from '../services/query-snapshot-reader';
import { QueryTreeBuilderService } from '../services/query-tree-builder.service';
import { readFetchXml } from '../services/xml-parsing-services/fetch-xml-reader';
import { generateFetchXml } from '../services/xml-parsing-services/generate-fetch-xml';
import { OldTreeBridge } from './old-tree-bridge';
import { OldTreePatcher, VERIFY_PATCH } from './old-tree-patcher';
import { QueryStore } from './query-store';

/** The steps that run the checks of the old tree take hundreds of milliseconds: they get fewer samples. */
const FAST = { warmup: 10, samples: 40 };
const SLOW = { warmup: 3, samples: 10 };
/** Runs per sample: the clock of the browser is too coarse for one run on a small query. */
const BATCHES: Record<number, number> = { 200: 5, 1000: 1 };

/** Times `run` alone: `after` puts the query back for the next run. */
function measure({ warmup, samples }: typeof FAST, batch: number, run: (index: number) => void, after: () => void = () => undefined): string {
  const times: number[] = [];
  let index = 0;

  for (let iteration = 0; iteration < warmup + samples; iteration++) {
    let time = 0;
    for (let count = 0; count < batch; count++) {
      const start = performance.now();
      run(index++);
      time += performance.now() - start;
      after();
    }
    if (iteration >= warmup) times.push(time / batch);
  }

  times.sort((a, b) => a - b);
  const at = (share: number) => times[Math.ceil(times.length * share) - 1].toFixed(2);
  return `${at(0.5)} | ${at(0.95)} | ${samples} |`;
}

describe('Store benchmark', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      // As in a production build: without the second read that checks the patch
      providers: [provideQueryBuilderTesting(), provideSpartanHlm(), { provide: VERIFY_PATCH, useValue: false }]
    });
  });

  for (const size of [200, 1000]) {
    it(`reads and writes a query of ${size} nodes`, () => {
      const nodeTree = TestBed.inject(NodeTreeService);
      const { text } = generateFetchXml(size);
      const parsed = readFetchXml(EditorState.create({ doc: text, extensions: [xml()] })).root!;
      nodeTree.replaceNodeTree(TestBed.inject(QueryTreeBuilderService).build(snapshotOfModel(treeFrom(parsed, newNodeId))));
      const bridge = TestBed.inject(OldTreeBridge);
      const patcher = TestBed.inject(OldTreePatcher);
      const batch = BATCHES[size];

      let state: BuilderState = bridge.read(null)!;
      const nodes = indexOf(state.tree).nodes;
      const entity = nodes.find(node => node.tag === 'entity')!;
      // The last one, and not the selected one
      const target = nodes.filter(node => node.tag === 'attribute').at(-1)!;
      const oldTarget = [...nodeTree.getNodeTree().value].find(node => node.id === target.id)!;
      const rows: string[] = [];
      const row = (step: string, times: string) => rows.push(`| ${nodes.length} | ${step} | ${times}`);

      const write = (value: string) => oldTarget.setAttribute({ EditorName: 'alias' } as IAttributeData, value);
      let written = 0;
      write('start');
      row('read after a write of a form (snapshot and reconcile)', measure(FAST, batch,
        () => { state = bridge.read(state)!; },
        () => write(`w${written++}`)));
      state = bridge.read(state)!;

      const run = (command: Command) => {
        const result = command(state, newNodeId);
        patcher.apply(state, result.state, result.added);
        state = result.state;
      };
      let addedId = '';
      const insertLink: Command = (current, newId) => {
        const result = addNode(entity.id, 'link-entity')(current, newId);
        addedId = result.added![0];
        return result;
      };

      const { root } = nodeTree.getNodeTree().value;
      const notify = root.onTreeChanged;
      root.onTreeChanged = null;
      const refresh = vi.spyOn(nodeTree, 'refresh').mockImplementation(() => undefined);
      row('command and transfer alone: one value', measure(FAST, batch, index => run(setAttribute(target.id, 'alias', `n${index}`))));
      row('command and transfer alone: insert a link', measure(FAST, batch, () => run(insertLink), () => run(removeNode(addedId))));
      root.onTreeChanged = notify;
      refresh.mockRestore();

      let added: QueryNode;
      const checks = TestBed.inject(QueryChecksService);
      // A write reaches the checks a microtask later: `current()` runs the waiting pass inside the timed step
      row('old way: one value', measure(SLOW, batch, index => {
        write(`o${index}`);
        checks.current();
      }));
      row('old way: insert a link', measure(SLOW, batch,
        () => {
          added = nodeTree.addNode('Link Entity', root.next);
          checks.current();
        },
        () => {
          nodeTree.removeNode(added);
          checks.current();
        }));

      const store = TestBed.inject(QueryStore);
      row('dispatch with history: one value', measure(SLOW, batch, index => store.dispatch(setAttribute(target.id, 'alias', `d${index}`))));
      row('dispatch with history: insert a link', measure(SLOW, batch,
        () => store.dispatch(insertLink),
        () => store.dispatch(removeNode(addedId))));

      console.log(`[store benchmark] ms\n| nodes | step | median | p95 | samples |\n|---|---|---|---|---|\n${rows.join('\n')}`);

      expect(indexOf(store.state.tree).nodes.length).toBe(nodes.length);
      expect(oldTarget.findAttribute('alias')!.value$.value).toMatch(/^d\d+$/);
      expect(checks.current()?.tree).toBe(store.state.tree);
    }, 120_000);
  }
});
