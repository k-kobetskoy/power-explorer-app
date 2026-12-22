/**
 * The core against the old code on the same queries, in turns in one run. Prints the times and asserts only that
 * both wrote the same text: a time limit would fail on a slow machine.
 */
import { TestBed } from '@angular/core/testing';
import { xml } from '@codemirror/lang-xml';
import { EditorState } from '@codemirror/state';
import { QueryNodeTree } from '../models/query-node-tree';
import { provideQueryBuilderTesting } from '../services/query-builder-test-providers';
import { renderFetchXmlWithSpans } from '../services/query-render.service';
import { QueryTreeBuilderService } from '../services/query-tree-builder.service';
import { ParsedElement, readFetchXml } from '../services/xml-parsing-services/fetch-xml-reader';
import { generateFetchXml } from '../services/xml-parsing-services/generate-fetch-xml';
import { snapshotFromParsed } from '../services/xml-parsing-services/parsed-element-snapshot';
import { ModelNode } from './model-node';
import { treeFrom } from './parse';
import { render } from './render';

const WARMUP = 10;
const SAMPLES = 40;
/** Runs per sample: the clock of the browser is too coarse for one run of a small query. */
const BATCHES: Record<number, number> = { 50: 20, 200: 5, 1000: 1 };

interface Times {
  median: number;
  p95: number;
}

function timesOf(samples: number[]): Times {
  const sorted = [...samples].sort((a, b) => a - b);
  const at = (share: number) => sorted[Math.ceil(sorted.length * share) - 1];
  return { median: at(0.5), p95: at(0.95) };
}

/** Milliseconds of one run. */
function measure(batch: number, run: () => void): number {
  const start = performance.now();
  for (let i = 0; i < batch; i++) run();
  return (performance.now() - start) / batch;
}

describe('Core benchmark: old and new in turns', () => {
  let builder: QueryTreeBuilderService;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: provideQueryBuilderTesting() });
    builder = TestBed.inject(QueryTreeBuilderService);
  });

  for (const size of [50, 200, 1000]) {
    it(`reads, builds and renders ${size} nodes`, () => {
      const { text, nodeCount } = generateFetchXml(size);
      const batch = BATCHES[size];
      const samples: Record<string, number[]> = {};
      const read = () => readFetchXml(EditorState.create({ doc: text, extensions: [xml()] })).root!;

      let parsed: ParsedElement = read();
      let oldTree: QueryNodeTree;
      let newTree: ModelNode;
      let oldText = '';
      let newText = '';
      let lastId = 0;
      const newId = () => `node-${++lastId}`;
      const dispose = (tree: QueryNodeTree) => [...tree].forEach(node => node.dispose());

      for (let iteration = 0; iteration < WARMUP + SAMPLES; iteration++) {
        const built: QueryNodeTree[] = [];
        const steps: [string, () => void][][] = [
          [['read', () => { parsed = read(); }]],
          [
            ['tree, old', () => { built.push(oldTree = builder.build(snapshotFromParsed(parsed))); }],
            ['tree, new', () => { newTree = treeFrom(parsed, newId); }]
          ],
          [
            ['render, old', () => { oldText = renderFetchXmlWithSpans(oldTree.root).text; }],
            ['render, new', () => { newText = render(newTree).text; }]
          ]
        ];

        for (const pair of steps) {
          // Neither side always goes first
          for (const [label, run] of iteration % 2 ? [...pair].reverse() : pair) {
            const time = measure(batch, run);
            if (iteration >= WARMUP) (samples[label] ??= []).push(time);
          }
        }

        built.forEach(dispose);
      }

      const rows = ['read', 'tree, old', 'tree, new', 'render, old', 'render, new'].map(label => {
        const { median, p95 } = timesOf(samples[label]);
        return `| ${nodeCount} | ${label} | ${median.toFixed(2)} | ${p95.toFixed(2)} |`;
      });
      console.log(`[core benchmark] ms, ${SAMPLES} samples of ${batch} run(s)\n| nodes | step | median | p95 |\n|---|---|---|---|\n${rows.join('\n')}`);

      expect(newText).toBe(oldText);
      expect(newText).toBe(text);
    }, 60_000);
  }
});
