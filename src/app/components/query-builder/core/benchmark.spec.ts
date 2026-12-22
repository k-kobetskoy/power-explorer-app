/**
 * The core against the old code on the same queries, in turns in one run, and the whole of one key press with the
 * real editor. Prints the times and asserts only what was written: a time limit would fail on a slow machine.
 */
import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { xml } from '@codemirror/lang-xml';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { provideIcons } from '@ng-icons/core';
import { lucideArrowLeftRight } from '@ng-icons/lucide';
import { BehaviorSubject } from 'rxjs';
import { SessionStore } from 'src/app/services/session-store';
import { sessionOf } from 'src/app/services/session-store.testing';
import { CodeEditorComponent } from '../code-editor/code-editor.component';
import { QueryNodeTree } from '../models/query-node-tree';
import { NodeTreeService } from '../services/node-tree.service';
import { provideQueryBuilderTesting } from '../services/query-builder-test-providers';
import { renderFetchXmlWithSpans } from '../services/query-render.service';
import { QueryTreeBuilderService } from '../services/query-tree-builder.service';
import { ParsedElement, readFetchXml } from '../services/xml-parsing-services/fetch-xml-reader';
import { generateFetchXml } from '../services/xml-parsing-services/generate-fetch-xml';
import { snapshotFromParsed } from '../services/xml-parsing-services/parsed-element-snapshot';
import { TreeValidationService } from '../services/tree-validation.service';
import { NO_METADATA } from './metadata';
import { ModelNode } from './model-node';
import { parse, treeFrom } from './parse';
import { render } from './render';
import { indexOf } from './tree-index';
import { setAttributes } from './tree-operations';
import { Validation, validate } from './validate';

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

/**
 * The worst case for `entityname`: half of the nodes are link-entities and their columns, the other half are
 * conditions that name one of them, by alias or by the table name that all of them share.
 */
function linkedQuery(targetNodes: number): string {
  const links = Math.floor((targetNodes - 3) / 3);
  const numbers = Array.from({ length: links }, (_, i) => i);
  const conditions = Array.from({ length: targetNodes - 3 - links * 2 }, (_, i) => {
    const entityName = i % 2 ? 'contact' : `c${i % links}`;
    return `<condition entityname="${entityName}" attribute="fullname" operator="null" />`;
  });

  return '<fetch><entity name="account">'
    + numbers.map(i => `<link-entity name="contact" from="parentcustomerid" to="accountid" alias="c${i}">`
      + '<attribute name="fullname" /></link-entity>').join('')
    + `<filter>${conditions.join('')}</filter></entity></fetch>`;
}

describe('Core benchmark: validate', () => {
  const queries: [string, (size: number) => string, boolean][] = [
    ['generated', size => generateFetchXml(size).text, false],
    ['many links and entityname', linkedQuery, true]
  ];

  for (const [name, textOf, hasProblems] of queries) {
    for (const size of [50, 200, 1000]) {
      it(`validates the ${name} query of ${size} nodes`, () => {
        let lastId = 0;
        const parsed = parse(textOf(size), { newId: () => `node-${++lastId}` });
        const tree = 'tree' in parsed ? parsed.tree : null!;
        const samples: number[] = [];
        let problems = 0;

        for (let iteration = 0; iteration < WARMUP + SAMPLES; iteration++) {
          // The index is kept per root, and after a change the root is new: each run builds it again
          const roots = Array.from({ length: BATCHES[size] }, () => ({ ...tree }));
          let next = 0;
          const time = measure(BATCHES[size], () => { problems = validate(roots[next++], NO_METADATA).problems.length; });
          if (iteration >= WARMUP) samples.push(time);
        }

        const { median, p95 } = timesOf(samples);
        console.log(`[validate benchmark] | ${name} | ${indexOf(tree).nodes.length} | ${median.toFixed(2)} | ${p95.toFixed(2)} | ${problems} problems |`);

        expect(problems > 0).toBe(hasProblems);
      }, 60_000);
    }
  }
});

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

/** Conditions on columns of each type, with lists, pairs, `valueof` and `entityname`, in links and outside them. */
function typedQuery(targetNodes: number): string {
  const inLink = '<attribute name="fullname" /><filter><condition attribute="creditlimit" operator="gt" value="5" />'
    + '<condition attribute="fullname" operator="eq" valueof="account.name" /></filter>';
  const conditions = [
    '<condition attribute="numberofemployees" operator="eq" value="12" />',
    '<condition attribute="revenue" operator="between"><value>1.5</value><value>20</value></condition>',
    '<condition attribute="createdon" operator="on" value="2024-01-31" />',
    '<condition attribute="accountid" operator="under" value="00000000-0000-0000-0000-000000000001" />',
    '<condition attribute="industrycode" operator="in"><value>1</value><value>2</value></condition>',
    '<condition attribute="name" operator="eq" valueof="c0.fullname" />',
    '<condition attribute="name" operator="ne" valueof="description" />',
    '<condition entityname="c1" attribute="fullname" operator="like" value="a%" />'
  ];
  const nodesOf = (xmlText: string) => (xmlText.match(/<(?!\/)/g) ?? []).length;

  const links: string[] = [];
  const own: string[] = [];
  // The fetch, the entity and its filter
  let count = 3;
  for (let i = 0; count < targetNodes * 0.4; i++) {
    const link = `<link-entity name="contact" from="parentcustomerid" to="accountid" alias="c${i}">${inLink}</link-entity>`;
    links.push(link);
    count += nodesOf(link);
  }
  for (let i = 0; count < targetNodes; i++) {
    const next = conditions[i % conditions.length];
    const fits = count + nodesOf(next) <= targetNodes ? next : '<condition attribute="name" operator="null" />';
    own.push(fits);
    count += nodesOf(fits);
  }

  return `<fetch><entity name="account">${links.join('')}<filter>${own.join('')}</filter></entity></fetch>`;
}

const TABLES = 800;
const COLUMNS = 300;

const tableNames = ['account', 'contact', ...Array.from({ length: TABLES - 2 }, (_, i) => `new_table${i}`)];

const KNOWN_COLUMNS: Record<string, Record<string, string>> = {
  account: {
    accountid: 'Uniqueidentifier', name: 'String', description: 'Memo', numberofemployees: 'Integer', revenue: 'Money',
    createdon: 'DateTime', industrycode: 'Picklist'
  },
  contact: {
    contactid: 'Uniqueidentifier', fullname: 'String', emailaddress1: 'String', creditlimit: 'Money',
    parentcustomerid: 'Customer', statecode: 'State'
  }
};

/** What Dataverse answers, for the made-up environment of a plausible size. */
function bodyOf(url: string): object {
  const table = /LogicalName='([^']*)'/.exec(url)?.[1];
  if (!table) {
    return {
      value: tableNames.map(name => ({ LogicalName: name, DisplayName: {}, EntitySetName: `${name}s`, PrimaryIdAttribute: `${name}id` }))
    };
  }
  if (url.includes('OneToManyRelationships')) {
    return { value: [{ ReferencedAttribute: `${table}id` }] };
  }
  const known = Object.entries(KNOWN_COLUMNS[table] ?? {});
  const columns = [
    ...Array.from({ length: COLUMNS - known.length }, (_, i): [string, string] => [`new_column${i}`, 'String']),
    ...known
  ];
  return {
    value: columns.map(([name, type]) =>
      ({ LogicalName: name, DisplayName: {}, AttributeType: type, IsValidForForm: true, IsValidForRead: true }))
  };
}

describe('Core benchmark: one key press', () => {
  const RUNS = 100;
  const KEY_PRESS_WARMUP = 20;

  const queries: [string, (size: number) => string][] = [
    ['generated', size => generateFetchXml(size).text],
    ['many links and entityname', linkedQuery],
    ['typed conditions and valueof', typedQuery]
  ];

  beforeEach(() => {
    const url = 'https://main.example.invalid';
    TestBed.configureTestingModule({
      providers: [
        ...provideQueryBuilderTesting(),
        provideIcons({ lucideArrowLeftRight }),
        { provide: SessionStore, useValue: sessionOf({ url, apiUrl: url, friendlyName: 'main', urlName: 'main' }) }
      ]
    });
  });

  for (const [name, textOf] of queries) {
    it(`types into the ${name} query of 1000 nodes`, () => {
      let lastId = 0;
      const parsed = parse(textOf(1000), { newId: () => `node-${++lastId}` });
      let tree = 'tree' in parsed ? parsed.tree : null!;
      const nodes = indexOf(tree).nodes.length;
      const conditions = indexOf(tree).active.filter(node => node.tag === 'condition'
        && node.attributes.some(attribute => attribute.name === 'value'));
      const target = conditions[Math.floor(conditions.length / 2)]
        ?? indexOf(tree).nodes[Math.floor(nodes / 2)];

      const trees = new BehaviorSubject<ModelNode>(tree);
      let result: Validation = null!;
      const subscription = TestBed.inject(TreeValidationService).validate$(trees).subscribe(next => result = next);
      const http = TestBed.inject(HttpTestingController);
      for (let requests = http.match(() => true); requests.length; requests = http.match(() => true)) {
        requests.forEach(request => request.flush(bodyOf(request.request.urlWithParams)));
      }
      expect(result.needs).toEqual([]);

      const fixture = TestBed.createComponent(CodeEditorComponent);
      fixture.nativeElement.style.cssText = 'display:block;width:800px';
      fixture.detectChanges();
      const view: EditorView = (fixture.componentInstance as unknown as { editorView: EditorView }).editorView;
      view.dom.style.height = '600px';
      const editorText = TestBed.inject(NodeTreeService).xmlRequest$;
      editorText.next(render(tree).text);
      view.coordsAtPos(0);

      const samples: Record<string, number[]> = {};
      for (let iteration = 0; iteration < KEY_PRESS_WARMUP + RUNS; iteration++) {
        const times: Record<string, number> = {};
        const timed = (stage: string, run: () => void) => times[stage] = measure(1, run);
        let next: ModelNode = null!;
        let text = '';

        timed('command', () => next = setAttributes(tree, target.id, { value: `${1000 + iteration}` }));
        timed('index', () => indexOf(next));
        timed('rules', () => trees.next(next));
        timed('render', () => text = render(next).text);
        // coordsAtPos makes the editor lay the change out now
        timed('editor', () => {
          editorText.next(text);
          view.coordsAtPos(0);
        });
        tree = next;

        if (iteration >= KEY_PRESS_WARMUP) {
          times['total'] = Object.values(times).reduce((sum, time) => sum + time, 0);
          Object.entries(times).forEach(([stage, time]) => (samples[stage] ??= []).push(time));
        }
      }

      const rows = Object.entries(samples).map(([stage, values]) => {
        const { median, p95 } = timesOf(values);
        return `| ${name} | ${nodes} | ${stage} | ${median.toFixed(1)} | ${p95.toFixed(1)} |`;
      });
      console.log(`[key press benchmark] ms, ${RUNS} key presses, ${TABLES} tables of ${COLUMNS} columns, `
        + `${result.problems.length} problems\n| query | nodes | stage | median | p95 |\n|---|---|---|---|---|\n${rows.join('\n')}`);

      expect(view.state.doc.toString()).toBe(render(tree).text);
      expect(result.checking).toEqual([]);
      subscription.unsubscribe();
      fixture.destroy();
    }, 120_000);
  }
});
