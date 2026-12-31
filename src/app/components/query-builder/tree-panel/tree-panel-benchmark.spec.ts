/**
 * What one letter typed into a node costs on large queries, with the tree panel drawn again, with each kind of names
 * in the tree. Prints the times
 * (`--reporters verbose` shows them) and asserts only that the panel was drawn: a time limit would fail on a slow machine.
 */
import { TestBed, discardPeriodicTasks, fakeAsync, flush, flushMicrotasks, tick } from '@angular/core/testing';
import { xml } from '@codemirror/lang-xml';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { of } from 'rxjs';
import { provideIcons } from '@ng-icons/core';
import { lucideArrowUpDown, lucideBox, lucideChevronDown, lucideDot, lucideFunnel, lucideLink2, lucideSettings2 } from '@ng-icons/lucide';
import { provideSpartanHlm } from '@spartan-ng/helm/utils';
import { TreeNameModeService } from '../../../services/tree-name-mode.service';
import { Metadata, NO_METADATA } from '../core/metadata';
import { IAttributeData } from '../models/constants/attribute-data';
import { MetadataSnapshotService } from '../services/metadata-snapshot.service';
import { provideQueryBuilderTesting } from '../services/query-builder-test-providers';
import { generateFetchXml } from '../services/xml-parsing-services/generate-fetch-xml';
import { XmlParseService } from '../services/xml-parsing-services/xml-parse.service';
import { TreePanelComponent } from './tree-panel.component';
import { testQuery } from '../services/query-testing';

const WARMUP = 3;
const SAMPLES = 15;

// Every table and column the generated query names has a display name
const named = (logicalName: string) =>
  ({ logicalName, displayName: `The ${logicalName}`, entitySetName: `${logicalName}s`, attributeType: 'String' });
const TABLES = ['account', 'contact'].map(named);
const COLUMNS = ['name', 'statecode', 'fullname', 'emailaddress1'].map(named);
const METADATA: Metadata = {
  ...NO_METADATA,
  entities: () => ({ state: 'loaded', data: TABLES }),
  columns: () => ({ state: 'loaded', data: COLUMNS })
};

describe('Tree panel benchmark', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [TreePanelComponent],
      providers: [provideQueryBuilderTesting(), provideSpartanHlm(),
        provideIcons({ lucideArrowUpDown, lucideBox, lucideChevronDown, lucideDot, lucideFunnel, lucideLink2, lucideSettings2 }),
        { provide: MetadataSnapshotService, useValue: { current: METADATA, metadata$: of(METADATA), load: () => undefined, retry: () => undefined } }]
    });
  });

  afterEach(() => TestBed.inject(TreeNameModeService).setMode('logical'));

  for (const [mode, size] of (['logical', 'both'] as const).flatMap(mode => [200, 1000].map(size => [mode, size] as const))) {
    it(`draws a query of ${size} nodes again after one letter, with ${mode} names`, fakeAsync(() => {
      TestBed.inject(TreeNameModeService).setMode(mode);
      const nodeTree = testQuery();
      const { text } = generateFetchXml(size);
      const view = new EditorView({ state: EditorState.create({ doc: text, extensions: [xml()] }) });
      expect(TestBed.inject(XmlParseService).parseXmlManually(view).errors).toEqual([]);
      view.destroy();
      const fixture = TestBed.createComponent(TreePanelComponent);
      const draw = () => {
        flushMicrotasks();
        fixture.detectChanges();
      };
      draw();
      tick(100);
      draw();

      const nodes = nodeTree.nodes();
      const target = nodes.filter(node => node.tagName === 'attribute').at(-1)!;
      nodeTree.selectedNode = target;
      draw();

      const times: number[] = [];
      for (let index = 0; index < WARMUP + SAMPLES; index++) {
        const start = performance.now();
        target.setAttribute({ EditorName: 'alias' } as IAttributeData, `letter${index}`);
        draw();
        const time = performance.now() - start;
        if (index >= WARMUP) times.push(time);
        tick(100);
        draw();
      }

      times.sort((a, b) => a - b);
      const at = (share: number) => times[Math.ceil(times.length * share) - 1].toFixed(2);
      console.log(`[tree panel benchmark] ms, ${mode} names\n| nodes | median | p95 | samples |\n|---|---|---|---|\n| ${nodes.length} | ${at(0.5)} | ${at(0.95)} | ${SAMPLES} |`);

      expect(fixture.nativeElement.querySelector('.tree-row.selected').textContent).toContain(`letter${WARMUP + SAMPLES - 1}`);

      fixture.destroy();
      flush();
      discardPeriodicTasks();
    }), 120_000);
  }
});
